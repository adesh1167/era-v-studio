<?php

declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');

/**
 * Sends a strict JSON response and terminates execution.
 *
 * @param array<string, mixed> $payload
 */
function respondJson(int $statusCode, array $payload): never
{
    http_response_code($statusCode);
    echo json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

/**
 * Loads key=value pairs from a local .env file into an associative array.
 *
 * @return array<string, string>
 */
function loadDotEnv(string $filePath): array
{
    $vars = [];
    if (!is_file($filePath) || !is_readable($filePath)) {
        return $vars;
    }

    $lines = file($filePath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if ($lines === false) {
        return $vars;
    }

    foreach ($lines as $line) {
        $trimmed = trim($line);
        if ($trimmed === '' || str_starts_with($trimmed, '#')) {
            continue;
        }

        $eqPos = strpos($trimmed, '=');
        if ($eqPos === false) {
            continue;
        }

        $key = trim(substr($trimmed, 0, $eqPos));
        $val = trim(substr($trimmed, $eqPos + 1));

        if (
            (str_starts_with($val, '"') && str_ends_with($val, '"')) ||
            (str_starts_with($val, "'") && str_ends_with($val, "'"))
        ) {
            $val = substr($val, 1, -1);
        }

        if ($key !== '') {
            $vars[$key] = $val;
        }
    }

    return $vars;
}

/**
 * Reads a configuration variable from .env or process environment.
 *
 * @param array<string, string> $dotEnv
 */
function getConfigValue(array $dotEnv, string $key, string $default = ''): string
{
    if (isset($dotEnv[$key]) && $dotEnv[$key] !== '') {
        return $dotEnv[$key];
    }
    $envVal = getenv($key);
    if (is_string($envVal) && $envVal !== '') {
        return $envVal;
    }
    return $default;
}

/**
 * Normalizes HTTP request headers across Apache, Nginx, and PHP-FPM.
 *
 * @return array<string, string>
 */
function getNormalizedHeaders(): array
{
    $headers = [];
    if (function_exists('getallheaders')) {
        foreach (getallheaders() as $name => $value) {
            $headers[strtolower((string) $name)] = trim((string) $value);
        }
    }

    foreach ($_SERVER as $key => $value) {
        if (!is_string($value)) {
            continue;
        }
        if (str_starts_with($key, 'HTTP_')) {
            $name = strtolower(str_replace('_', '-', substr($key, 5)));
            $headers[$name] = trim($value);
        }
    }

    return $headers;
}

function containsCrlf(string $value): bool
{
    return str_contains($value, "\r") || str_contains($value, "\n");
}

function smtpReadResponse($socket): string
{
    $response = '';
    while (($line = fgets($socket, 2048)) !== false) {
        $response .= $line;
        if (strlen($line) < 4 || $line[3] === ' ') {
            break;
        }
    }
    return $response;
}

function smtpExpect($socket, array $expectedCodes, string $stage): string
{
    $response = smtpReadResponse($socket);
    $code = (int) substr($response, 0, 3);
    if (!in_array($code, $expectedCodes, true)) {
        throw new RuntimeException("SMTP {$stage} failed ({$code}): " . trim($response));
    }
    return $response;
}

function smtpWrite($socket, string $command): void
{
    $written = fwrite($socket, $command . "\r\n");
    if ($written === false) {
        throw new RuntimeException('Failed writing command to SMTP socket.');
    }
}

function encodeMimeHeader(string $value): string
{
    return '=?UTF-8?B?' . base64_encode($value) . '?=';
}

/**
 * Fallback authenticated SMTP socket client for Hostinger (465 SSL / 587 STARTTLS).
 */
function sendViaSmtpSocket(
    string $host,
    int $port,
    string $user,
    string $pass,
    string $fromEmail,
    string $fromName,
    string $to,
    string $subject,
    string $html,
    string $text
): void {
    $transport = $port === 465 ? "ssl://{$host}:{$port}" : "tcp://{$host}:{$port}";
    $errno = 0;
    $errstr = '';

    $socket = @stream_socket_client(
        $transport,
        $errno,
        $errstr,
        20,
        STREAM_CLIENT_CONNECT
    );

    if (!is_resource($socket)) {
        throw new RuntimeException("Unable to connect to SMTP host {$host}:{$port} ({$errstr})");
    }

    stream_set_timeout($socket, 20);

    try {
        smtpExpect($socket, [220], 'greeting');

        $serverName = $_SERVER['SERVER_NAME'] ?? 'localhost';
        smtpWrite($socket, "EHLO {$serverName}");
        smtpExpect($socket, [250], 'EHLO');

        if ($port !== 465) {
            smtpWrite($socket, 'STARTTLS');
            smtpExpect($socket, [220], 'STARTTLS');
            if (!stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
                throw new RuntimeException('Failed to negotiate STARTTLS encryption.');
            }
            smtpWrite($socket, "EHLO {$serverName}");
            smtpExpect($socket, [250], 'EHLO after STARTTLS');
        }

        smtpWrite($socket, 'AUTH LOGIN');
        smtpExpect($socket, [334], 'AUTH LOGIN');

        smtpWrite($socket, base64_encode($user));
        smtpExpect($socket, [334], 'AUTH username');

        smtpWrite($socket, base64_encode($pass));
        smtpExpect($socket, [235], 'AUTH password');

        smtpWrite($socket, "MAIL FROM:<{$fromEmail}>");
        smtpExpect($socket, [250], 'MAIL FROM');

        smtpWrite($socket, "RCPT TO:<{$to}>");
        smtpExpect($socket, [250, 251], 'RCPT TO');

        smtpWrite($socket, 'DATA');
        smtpExpect($socket, [354], 'DATA');

        $boundary = 'b_' . bin2hex(random_bytes(12));
        $safeFromName = str_replace('"', '', $fromName);
        $plainBody = $text !== '' ? $text : strip_tags($html);
        $htmlBody = $html !== '' ? $html : nl2br(htmlspecialchars($plainBody, ENT_QUOTES, 'UTF-8'));

        $headers = [
            "Date: " . date('r'),
            "From: " . encodeMimeHeader($safeFromName) . " <{$fromEmail}>",
            "To: <{$to}>",
            "Subject: " . encodeMimeHeader($subject),
            "MIME-Version: 1.0",
            "Content-Type: multipart/alternative; boundary=\"{$boundary}\"",
        ];

        $message = implode("\r\n", $headers) . "\r\n\r\n";
        $message .= "--{$boundary}\r\n";
        $message .= "Content-Type: text/plain; charset=UTF-8\r\n";
        $message .= "Content-Transfer-Encoding: base64\r\n\r\n";
        $message .= chunk_split(base64_encode($plainBody)) . "\r\n";
        $message .= "--{$boundary}\r\n";
        $message .= "Content-Type: text/html; charset=UTF-8\r\n";
        $message .= "Content-Transfer-Encoding: base64\r\n\r\n";
        $message .= chunk_split(base64_encode($htmlBody)) . "\r\n";
        $message .= "--{$boundary}--\r\n";

        // Dot-stuff lines beginning with a period per RFC 5321
        $stuffed = preg_replace('/^\./m', '..', $message) ?? $message;
        $written = fwrite($socket, $stuffed . "\r\n.\r\n");
        if ($written === false) {
            throw new RuntimeException('Failed sending SMTP message body.');
        }

        smtpExpect($socket, [250], 'DATA end');
        smtpWrite($socket, 'QUIT');
    } finally {
        fclose($socket);
    }
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    respondJson(405, ['success' => false, 'error' => 'Method not allowed. Use POST.']);
}

$dotEnv = loadDotEnv(__DIR__ . '/.env');
$expectedSecret = getConfigValue($dotEnv, 'MAILER_SECRET');
if ($expectedSecret === '') {
    respondJson(503, ['success' => false, 'error' => 'MAILER_SECRET is not configured.']);
}

$rawBody = file_get_contents('php://input');
if ($rawBody === false || $rawBody === '') {
    respondJson(400, ['success' => false, 'error' => 'Empty request body.']);
}

$headers = getNormalizedHeaders();
$secretHeader = $headers['x-mailer-secret'] ?? '';
$authHeader = $headers['authorization'] ?? '';
$signatureHeader = $headers['x-mailer-signature'] ?? '';

$bearerToken = '';
if (stripos($authHeader, 'Bearer ') === 0) {
    $bearerToken = trim(substr($authHeader, 7));
}

$expectedHmac = hash_hmac('sha256', $rawBody, $expectedSecret);
$authorized =
    ($secretHeader !== '' && hash_equals($expectedSecret, $secretHeader)) ||
    ($bearerToken !== '' && hash_equals($expectedSecret, $bearerToken)) ||
    ($signatureHeader !== '' && hash_equals($expectedHmac, strtolower($signatureHeader)));

if (!$authorized) {
    respondJson(401, ['success' => false, 'error' => 'Unauthorized mailer request.']);
}

try {
    /** @var mixed $payload */
    $payload = json_decode($rawBody, true, 512, JSON_THROW_ON_ERROR);
} catch (Throwable) {
    respondJson(400, ['success' => false, 'error' => 'Invalid JSON body.']);
}

if (!is_array($payload)) {
    respondJson(400, ['success' => false, 'error' => 'JSON body must be an object.']);
}

$to = trim((string) ($payload['to'] ?? ''));
$subject = trim((string) ($payload['subject'] ?? ''));
$html = (string) ($payload['html'] ?? '');
$text = (string) ($payload['text'] ?? '');

if ($to === '' || filter_var($to, FILTER_VALIDATE_EMAIL) === false || containsCrlf($to)) {
    respondJson(400, ['success' => false, 'error' => 'A valid recipient email address is required.']);
}

if ($subject === '' || containsCrlf($subject)) {
    respondJson(400, ['success' => false, 'error' => 'A valid single-line subject is required.']);
}

if (trim($html) === '' && trim($text) === '') {
    respondJson(400, ['success' => false, 'error' => 'Either html or text body is required.']);
}

$smtpHost = getConfigValue($dotEnv, 'SMTP_HOST', 'smtp.hostinger.com');
$smtpPort = (int) getConfigValue($dotEnv, 'SMTP_PORT', '465');
$smtpUser = getConfigValue($dotEnv, 'SMTP_USER');
$smtpPass = getConfigValue($dotEnv, 'SMTP_PASS');
$fromName = getConfigValue($dotEnv, 'EMAIL_FROM_NAME', 'Neon Coast Studio');
$fromAddress = getConfigValue($dotEnv, 'EMAIL_FROM_ADDRESS', $smtpUser);

if ($smtpUser === '' || $smtpPass === '' || $fromAddress === '') {
    respondJson(503, ['success' => false, 'error' => 'SMTP credentials are not configured.']);
}

$autoloadPath = __DIR__ . '/vendor/autoload.php';

try {
    if (is_file($autoloadPath)) {
        require_once $autoloadPath;
        $mail = new \PHPMailer\PHPMailer\PHPMailer(true);
        $mail->isSMTP();
        $mail->Host = $smtpHost;
        $mail->SMTPAuth = true;
        $mail->Username = $smtpUser;
        $mail->Password = $smtpPass;
        $mail->Port = $smtpPort;
        $mail->SMTPSecure = $smtpPort === 465
            ? \PHPMailer\PHPMailer\PHPMailer::ENCRYPTION_SMTPS
            : \PHPMailer\PHPMailer\PHPMailer::ENCRYPTION_STARTTLS;
        $mail->CharSet = 'UTF-8';
        $mail->setFrom($fromAddress, $fromName);
        $mail->addAddress($to);
        $mail->Subject = $subject;

        if (trim($html) !== '') {
            $mail->isHTML(true);
            $mail->Body = $html;
            $mail->AltBody = trim($text) !== '' ? $text : strip_tags($html);
        } else {
            $mail->isHTML(false);
            $mail->Body = $text;
        }

        $mail->send();
        respondJson(200, ['success' => true, 'transport' => 'phpmailer']);
    }

    sendViaSmtpSocket(
        $smtpHost,
        $smtpPort,
        $smtpUser,
        $smtpPass,
        $fromAddress,
        $fromName,
        $to,
        $subject,
        $html,
        $text
    );

    respondJson(200, ['success' => true, 'transport' => 'smtp_socket']);
} catch (Throwable $err) {
    respondJson(502, [
        'success' => false,
        'error' => 'SMTP delivery failed: ' . $err->getMessage(),
    ]);
}
