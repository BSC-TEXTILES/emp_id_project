import { redirect } from "next/navigation";
import { getSessionUser } from "@bsc/backend/lib/auth";

export default async function HomePage() {
  const user = await getSessionUser();
  redirect(user ? "/dashboard" : "/login");
}
