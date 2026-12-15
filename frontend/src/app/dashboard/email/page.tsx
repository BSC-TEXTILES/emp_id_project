import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { EmailCenter } from "@/components/email/email-center";

export const dynamic = "force-dynamic";

export default async function EmailPage() {
  const user = await requirePageUser("email.view");
  return <EmailCenter canManage={can(user, "email.manage")} />;
}
