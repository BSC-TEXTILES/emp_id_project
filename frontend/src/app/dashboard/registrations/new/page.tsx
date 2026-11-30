import { requirePageUser } from "@bsc/backend/lib/auth";
import { getRegistrationOptions } from "@bsc/backend/lib/masters";
import { RegistrationForm } from "@/components/registration/registration-form";

export const dynamic = "force-dynamic";

export default async function NewRegistrationPage() {
  await requirePageUser("registrations.create");
  const options = await getRegistrationOptions();

  return (
    <div>
      <div className="mb-6">
        <h1 className="page-title">Employee Registration</h1>
        <p className="page-subtitle">
          Register a new employee on behalf of HR. The submission enters the pending verification queue, where an
          authorised user can approve it and generate the employee ID and QR code.
        </p>
      </div>
      <RegistrationForm options={options} mode="hr" />
    </div>
  );
}
