import path from "node:path";
import dotenv from "dotenv";
import { cert, getApp, getApps, initializeApp } from "firebase-admin/app";
import { getAuth, type UserRecord } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { AdminRoleSchema, type AdminRole } from "../packages/shared/src/admin";

const ROOT_DIR = path.resolve(__dirname, "..");

dotenv.config({ path: path.join(ROOT_DIR, ".env") });
dotenv.config({ path: path.join(ROOT_DIR, "apps", "web", ".env.local") });

type CliRole = AdminRole | "none";

interface CliOptions {
  help: boolean;
  email: string | null;
  uid: string | null;
  role: CliRole | null;
  force: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    help: false,
    email: null,
    uid: null,
    role: null,
    force: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--force") {
      opts.force = true;
    } else if (arg === "--email") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-")) {
        throw new Error("Missing value after --email");
      }
      opts.email = next.trim();
      i++;
    } else if (arg.startsWith("--email=")) {
      opts.email = arg.slice("--email=".length).trim();
    } else if (arg === "--uid") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-")) {
        throw new Error("Missing value after --uid");
      }
      opts.uid = next.trim();
      i++;
    } else if (arg.startsWith("--uid=")) {
      opts.uid = arg.slice("--uid=".length).trim();
    } else if (arg === "--role") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-")) {
        throw new Error("Missing value after --role");
      }
      opts.role = parseRoleValue(next.trim());
      i++;
    } else if (arg.startsWith("--role=")) {
      opts.role = parseRoleValue(arg.slice("--role=".length).trim());
    } else {
      throw new Error(`Unknown CLI flag: ${arg}`);
    }
  }

  return opts;
}

function parseRoleValue(raw: string): CliRole {
  if (raw === "none") {
    return "none";
  }
  const parsed = AdminRoleSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `Invalid role "${raw}". Expected super_admin, support, content_editor, or none.`
    );
  }
  return parsed.data;
}

function printHelp(): void {
  console.log(`Era V Studio — Admin Role Bootstrap CLI

Usage:
  npm run admin:role -- (--email <email> | --uid <uid>) --role <role> [--force]

Options:
  --email <email>    Look up target Firebase Auth user by email
  --uid <uid>        Look up target Firebase Auth user by UID
  --role <role>      super_admin | support | content_editor | none (revokes admin role)
  --force            Bypass the last-super_admin safety guard
  --help, -h         Show this help message and exit

Environment Variables:
  FIREBASE_PROJECT_ID / ADMIN_FIREBASE_PROJECT_ID
  FIREBASE_CLIENT_EMAIL / ADMIN_FIREBASE_CLIENT_EMAIL
  FIREBASE_PRIVATE_KEY / ADMIN_FIREBASE_PRIVATE_KEY
`);
}

function initAdminApp() {
  if (getApps().length > 0) {
    return getApp();
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID || process.env.ADMIN_FIREBASE_PROJECT_ID;
  const clientEmail =
    process.env.FIREBASE_CLIENT_EMAIL ||
    process.env.ADMIN_FIREBASE_CLIENT_EMAIL;
  const privateKey = (
    process.env.FIREBASE_PRIVATE_KEY || process.env.ADMIN_FIREBASE_PRIVATE_KEY
  )?.replace(/\\n/g, "\n");

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error(
      "Firebase Admin SDK credentials not found. Configure FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY in .env or apps/web/.env.local."
    );
  }

  return initializeApp({
    credential: cert({
      projectId,
      clientEmail,
      privateKey,
    }),
  });
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  if (!opts.email && !opts.uid) {
    throw new Error("Provide --email <email> or --uid <uid>. Run with --help for usage.");
  }
  if (!opts.role) {
    throw new Error("Provide --role <super_admin|support|content_editor|none>.");
  }

  const app = initAdminApp();
  const auth = getAuth(app);
  const db = getFirestore(app);

  let targetUser: UserRecord;
  if (opts.uid) {
    targetUser = await auth.getUser(opts.uid);
  } else {
    targetUser = await auth.getUserByEmail(opts.email!);
  }

  const currentClaims = (targetUser.customClaims ?? {}) as Record<string, unknown>;
  const previousRoleParsed = AdminRoleSchema.safeParse(currentClaims.adminRole);
  const previousRole: AdminRole | null = previousRoleParsed.success
    ? previousRoleParsed.data
    : null;

  if (
    previousRole === "super_admin" &&
    opts.role !== "super_admin" &&
    !opts.force
  ) {
    const superAdminsSnap = await db
      .collection("admin_users")
      .where("role", "==", "super_admin")
      .get();
    const otherSuperAdmins = superAdminsSnap.docs.filter(
      (doc) => doc.id !== targetUser.uid
    );
    if (otherSuperAdmins.length === 0) {
      throw new Error(
        "Refusing to remove or downgrade the last super_admin. Pass --force to override."
      );
    }
  }

  const nextClaims = { ...currentClaims };
  if (opts.role === "none") {
    delete nextClaims.adminRole;
  } else {
    nextClaims.adminRole = opts.role;
  }

  await auth.setCustomUserClaims(
    targetUser.uid,
    Object.keys(nextClaims).length > 0 ? nextClaims : null
  );
  await auth.revokeRefreshTokens(targetUser.uid);

  const nowIso = new Date().toISOString();
  const adminUserRef = db.collection("admin_users").doc(targetUser.uid);

  if (opts.role === "none") {
    await adminUserRef.delete();
  } else {
    const existingSnap = await adminUserRef.get();
    const existingData = existingSnap.data();
    await adminUserRef.set(
      {
        uid: targetUser.uid,
        email: targetUser.email ?? "",
        displayName: targetUser.displayName ?? null,
        role: opts.role,
        appointedBy: existingData?.appointedBy ?? "cli",
        createdAt: existingData?.createdAt ?? nowIso,
        updatedAt: nowIso,
      },
      { merge: true }
    );
  }

  const auditRef = db.collection("admin_audit_logs").doc();
  await auditRef.set({
    id: auditRef.id,
    actorUid: "cli",
    actorEmail: "cli@local",
    actorRole: "super_admin",
    action: opts.role === "none" ? "team.revoke" : "team.set_role",
    targetType: "team",
    targetId: targetUser.uid,
    reason: "CLI bootstrap role update",
    before: { role: previousRole },
    after: { role: opts.role === "none" ? null : opts.role },
    createdAt: nowIso,
    createdAtTs: FieldValue.serverTimestamp(),
  });

  console.log(
    `[admin:role] Updated ${targetUser.email ?? targetUser.uid} (${targetUser.uid}): ${previousRole ?? "none"} -> ${opts.role}. Refresh tokens revoked.`
  );
}

main().catch((err) => {
  console.error(
    "[admin:role] Error:",
    err instanceof Error ? err.message : String(err)
  );
  process.exit(1);
});
