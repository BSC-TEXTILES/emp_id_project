import { MysqlClient } from "../../backend/database/mysql-client";
import { seedTextileCatalog } from "./catalog-data";

const db = new MysqlClient();

async function main() {
  const result = await seedTextileCatalog(db);
  console.log("Textile catalogue ready:", result);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
