import { handler, json } from "../../lib/http";
import { getRegistrationOptions } from "../../lib/masters";

/**
 * Public options for the employee self-registration form: only active master
 * data is exposed, and never any employee information.
 */
export const GET = handler(async () => {
  const options = await getRegistrationOptions();
  return json(options);
});
