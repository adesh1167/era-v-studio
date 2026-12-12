import { Suspense } from "react";
import { AdminTemplateEditorClient } from "@/components/admin/AdminTemplateEditorClient";

export const instant = false;

export default function AdminTemplateEditorPage() {
  return (
    <Suspense fallback={null}>
      <AdminTemplateEditorClient />
    </Suspense>
  );
}
