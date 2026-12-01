import type { MysqlClient as PrismaClient } from "../../backend/database/mysql-client";

type SubsectionSeed = { name: string; nameKn: string };
type SectionSeed = { name: string; nameKn: string; subsections: SubsectionSeed[] };
type DepartmentSeed = { name: string; nameKn: string; sections: SectionSeed[] };

/**
 * Initial textile / retail organisation catalogue.
 *
 * These are *database* records, not frontend constants: administrators can
 * rename, deactivate, extend or delete them. The seed is idempotent and never
 * duplicates an existing department, section or subsection.
 */
export const TEXTILE_CATALOG: DepartmentSeed[] = [
  {
    name: "Sarees",
    nameKn: "ಸೀರೆಗಳು",
    sections: [
      {
        name: "Saree Collection",
        nameKn: "ಸೀರೆ ಸಂಗ್ರಹ",
        subsections: [
          { name: "Silk", nameKn: "ಸಿಲ್ಕ್" },
          { name: "Cotton", nameKn: "ಹತ್ತಿ" },
          { name: "Designer", nameKn: "ವಿನ್ಯಾಸಕ" },
          { name: "Bridal", nameKn: "ವಧು" },
          { name: "Printed", nameKn: "ಮುದ್ರಿತ" },
        ],
      },
    ],
  },
  {
    name: "Men's Wear",
    nameKn: "ಪುರುಷರ ಉಡುಪು",
    sections: [
      {
        name: "Formal Wear",
        nameKn: "ಔಪಚಾರಿಕ ಉಡುಪು",
        subsections: [
          { name: "Shirts", nameKn: "ಅಂಗಿ" },
          { name: "Trousers", nameKn: "ಪ್ಯಾಂಟ್" },
          { name: "Blazers", nameKn: "ಬ್ಲೇಜರ್" },
          { name: "Suits", nameKn: "ಸೂಟ್" },
        ],
      },
      {
        name: "Casual Wear",
        nameKn: "ಸಾಂದರ್ಭಿಕ ಉಡುಪು",
        subsections: [
          { name: "T-shirts", nameKn: "ಟಿ-ಶರ್ಟ್" },
          { name: "Jeans", nameKn: "ಜೀನ್ಸ್" },
          { name: "Shorts", nameKn: "ಶಾರ್ಟ್ಸ್" },
          { name: "Casual Shirts", nameKn: "ಸಾಂದರ್ಭಿಕ ಅಂಗಿ" },
        ],
      },
      {
        name: "Ethnic Wear",
        nameKn: "ಸಾಂಪ್ರದಾಯಿಕ ಉಡುಪು",
        subsections: [
          { name: "Kurta", nameKn: "ಕುರ್ತಾ" },
          { name: "Sherwani", nameKn: "ಶೇರ್ವಾನಿ" },
          { name: "Dhoti", nameKn: "ಧೋತಿ" },
        ],
      },
    ],
  },
  {
    name: "Women's Wear",
    nameKn: "ಮಹಿಳೆಯರ ಉಡುಪು",
    sections: [
      {
        name: "Ethnic Wear",
        nameKn: "ಸಾಂಪ್ರದಾಯಿಕ ಉಡುಪು",
        subsections: [
          { name: "Kurtis", nameKn: "ಕುರ್ತಿ" },
          { name: "Salwar Suits", nameKn: "ಸಲ್ವಾರ್ ಸೂಟ್" },
          { name: "Lehenga", nameKn: "ಲೆಹೆಂಗಾ" },
          { name: "Dress Materials", nameKn: "ಡ್ರೆಸ್ ಮೆಟೀರಿಯಲ್" },
        ],
      },
      {
        name: "Western Wear",
        nameKn: "ಪಾಶ್ಚಾತ್ಯ ಉಡುಪು",
        subsections: [
          { name: "Tops", nameKn: "ಟಾಪ್" },
          { name: "Jeans", nameKn: "ಜೀನ್ಸ್" },
          { name: "Dresses", nameKn: "ಡ್ರೆಸ್" },
          { name: "Leggings", nameKn: "ಲೆಗಿಂಗ್ಸ್" },
        ],
      },
    ],
  },
  {
    name: "Kids' Wear",
    nameKn: "ಮಕ್ಕಳ ಉಡುಪು",
    sections: [
      {
        name: "Boys' Wear",
        nameKn: "ಹುಡುಗರ ಉಡುಪು",
        subsections: [
          { name: "Shirts", nameKn: "ಅಂಗಿ" },
          { name: "T-shirts", nameKn: "ಟಿ-ಶರ್ಟ್" },
          { name: "Jeans", nameKn: "ಜೀನ್ಸ್" },
          { name: "Ethnic Wear", nameKn: "ಸಾಂಪ್ರದಾಯಿಕ ಉಡುಪು" },
        ],
      },
      {
        name: "Girls' Wear",
        nameKn: "ಹುಡುಗಿಯರ ಉಡುಪು",
        subsections: [
          { name: "Frocks", nameKn: "ಫ್ರಾಕ್" },
          { name: "Dresses", nameKn: "ಡ್ರೆಸ್" },
          { name: "Tops", nameKn: "ಟಾಪ್" },
          { name: "Ethnic Wear", nameKn: "ಸಾಂಪ್ರದಾಯಿಕ ಉಡುಪು" },
        ],
      },
      {
        name: "Infant Wear",
        nameKn: "ಶಿಶು ಉಡುಪು",
        subsections: [
          { name: "Newborn Clothing", nameKn: "ನವಜಾತ ಉಡುಪು" },
          { name: "Baby Accessories", nameKn: "ಶಿಶು ಪರಿಕರಗಳು" },
        ],
      },
    ],
  },
  {
    name: "Cosmetics",
    nameKn: "ಸೌಂದರ್ಯವರ್ಧಕಗಳು",
    sections: [
      {
        name: "Makeup",
        nameKn: "ಮೇಕ್ಅಪ್",
        subsections: [
          { name: "Face", nameKn: "ಮುಖ" },
          { name: "Eyes", nameKn: "ಕಣ್ಣು" },
          { name: "Lips", nameKn: "ತುಟಿ" },
          { name: "Nails", nameKn: "ಉಗುರು" },
        ],
      },
      {
        name: "Personal Care",
        nameKn: "ವೈಯಕ್ತಿಕ ಆರೈಕೆ",
        subsections: [
          { name: "Skin Care", nameKn: "ಚರ್ಮ ಆರೈಕೆ" },
          { name: "Hair Care", nameKn: "ಕೂದಲು ಆರೈಕೆ" },
          { name: "Fragrances", nameKn: "ಸುಗಂಧ" },
        ],
      },
    ],
  },
  {
    name: "Accessories",
    nameKn: "ಪರಿಕರಗಳು",
    sections: [
      {
        name: "Fashion Accessories",
        nameKn: "ಫ್ಯಾಷನ್ ಪರಿಕರಗಳು",
        subsections: [
          { name: "Handbags", nameKn: "ಕೈಚೀಲ" },
          { name: "Jewellery", nameKn: "ಆಭರಣ" },
          { name: "Belts", nameKn: "ಬೆಲ್ಟ್" },
          { name: "Wallets", nameKn: "ವಾಲೆಟ್" },
        ],
      },
    ],
  },
  {
    name: "Footwear",
    nameKn: "ಪಾದರಕ್ಷೆಗಳು",
    sections: [
      {
        name: "Footwear Collection",
        nameKn: "ಪಾದರಕ್ಷೆ ಸಂಗ್ರಹ",
        subsections: [
          { name: "Men's Footwear", nameKn: "ಪುರುಷರ ಪಾದರಕ್ಷೆ" },
          { name: "Women's Footwear", nameKn: "ಮಹಿಳೆಯರ ಪಾದರಕ್ಷೆ" },
          { name: "Kids' Footwear", nameKn: "ಮಕ್ಕಳ ಪಾದರಕ್ಷೆ" },
        ],
      },
    ],
  },
  {
    name: "Home Furnishing",
    nameKn: "ಮನೆ ಅಲಂಕರಣ",
    sections: [
      {
        name: "Household Textiles",
        nameKn: "ಮನೆ ಬಟ್ಟೆಗಳು",
        subsections: [
          { name: "Bedsheets", nameKn: "ಹಾಸಿಗೆ ಹೊದಿಕೆ" },
          { name: "Curtains", nameKn: "ಪರದೆ" },
          { name: "Towels", nameKn: "ಟವೆಲ್" },
          { name: "Blankets", nameKn: "ಕಂಬಳಿ" },
        ],
      },
    ],
  },
  {
    name: "Fabrics",
    nameKn: "ಬಟ್ಟೆಗಳು",
    sections: [
      {
        name: "Textile Materials",
        nameKn: "ಬಟ್ಟೆ ವಸ್ತುಗಳು",
        subsections: [
          { name: "Cotton", nameKn: "ಹತ್ತಿ" },
          { name: "Silk", nameKn: "ಸಿಲ್ಕ್" },
          { name: "Polyester", nameKn: "ಪಾಲಿಯೆಸ್ಟರ್" },
          { name: "Linen", nameKn: "ನಾರು" },
        ],
      },
    ],
  },
  {
    name: "Innerwear",
    nameKn: "ಒಳ ಉಡುಪು",
    sections: [
      {
        name: "Innerwear Collection",
        nameKn: "ಒಳ ಉಡುಪು ಸಂಗ್ರಹ",
        subsections: [
          { name: "Men's Innerwear", nameKn: "ಪುರುಷರ ಒಳ ಉಡುಪು" },
          { name: "Women's Innerwear", nameKn: "ಮಹಿಳೆಯರ ಒಳ ಉಡುಪು" },
          { name: "Kids' Innerwear", nameKn: "ಮಕ್ಕಳ ಒಳ ಉಡುಪು" },
        ],
      },
    ],
  },
  {
    name: "Billing",
    nameKn: "ಬಿಲ್ಲಿಂಗ್",
    sections: [
      {
        name: "Billing Counter",
        nameKn: "ಬಿಲ್ಲಿಂಗ್ ಕೌಂಟರ್",
        subsections: [
          { name: "Cash Billing", nameKn: "ನಗದು ಬಿಲ್ಲಿಂಗ್" },
          { name: "Digital Payments", nameKn: "ಡಿಜಿಟಲ್ ಪಾವತಿ" },
          { name: "Returns", nameKn: "ವಾಪಸಾತಿ" },
        ],
      },
    ],
  },
  {
    name: "Inventory",
    nameKn: "ದಾಸ್ತಾನು",
    sections: [
      {
        name: "Stock Management",
        nameKn: "ದಾಸ್ತಾನು ನಿರ್ವಹಣೆ",
        subsections: [
          { name: "Receiving", nameKn: "ಸ್ವೀಕಾರ" },
          { name: "Stockroom", nameKn: "ದಾಸ್ತಾನು ಕೊಠಡಿ" },
          { name: "Stock Transfers", nameKn: "ದಾಸ್ತಾನು ವರ್ಗಾವಣೆ" },
        ],
      },
    ],
  },
  {
    name: "Visual Merchandising",
    nameKn: "ದೃಶ್ಯ ಮಾರಾಟ ಪ್ರದರ್ಶನ",
    sections: [
      {
        name: "Display Management",
        nameKn: "ಪ್ರದರ್ಶನ ನಿರ್ವಹಣೆ",
        subsections: [
          { name: "Window Display", nameKn: "ಕಿಟಕಿ ಪ್ರದರ್ಶನ" },
          { name: "Floor Display", nameKn: "ಮಹಡಿ ಪ್ರದರ್ಶನ" },
          { name: "Mannequins", nameKn: "ಮ್ಯಾನೆಕ್ವಿನ್" },
        ],
      },
    ],
  },
  {
    name: "Human Resources",
    nameKn: "ಮಾನವ ಸಂಪನ್ಮೂಲ",
    sections: [
      {
        name: "Employee Management",
        nameKn: "ನೌಕರ ನಿರ್ವಹಣೆ",
        subsections: [
          { name: "Recruitment", nameKn: "ನೇಮಕಾತಿ" },
          { name: "Attendance", nameKn: "ಹಾಜರಾತಿ" },
          { name: "Leave", nameKn: "ರಜೆ" },
        ],
      },
    ],
  },
  {
    name: "Salary and Payroll",
    nameKn: "ಸಂಬಳ ಮತ್ತು ಪೇರೋಲ್",
    sections: [
      {
        name: "Payroll Management",
        nameKn: "ಪೇರೋಲ್ ನಿರ್ವಹಣೆ",
        subsections: [
          { name: "Salary Processing", nameKn: "ಸಂಬಳ ಪ್ರಕ್ರಿಯೆ" },
          { name: "Incentives", nameKn: "ಪ್ರೋತ್ಸಾಹಧನ" },
          { name: "Deductions", nameKn: "ಕಡಿತಗಳು" },
        ],
      },
    ],
  },
  {
    name: "Accounts",
    nameKn: "ಲೆಕ್ಕಪತ್ರ",
    sections: [
      {
        name: "Finance",
        nameKn: "ಹಣಕಾಸು",
        subsections: [
          { name: "Accounts Payable", nameKn: "ಪಾವತಿ ಖಾತೆಗಳು" },
          { name: "Accounts Receivable", nameKn: "ಸ್ವೀಕೃತಿ ಖಾತೆಗಳು" },
          { name: "Expenses", nameKn: "ಖರ್ಚುಗಳು" },
        ],
      },
    ],
  },
  {
    name: "Customer Service",
    nameKn: "ಗ್ರಾಹಕ ಸೇವೆ",
    sections: [
      {
        name: "Customer Support",
        nameKn: "ಗ್ರಾಹಕ ಬೆಂಬಲ",
        subsections: [
          { name: "Complaints", nameKn: "ದೂರುಗಳು" },
          { name: "Exchanges", nameKn: "ವಿನಿಮಯ" },
          { name: "Returns", nameKn: "ವಾಪಸಾತಿ" },
        ],
      },
    ],
  },
  {
    name: "Security",
    nameKn: "ಭದ್ರತೆ",
    sections: [
      {
        name: "Store Security",
        nameKn: "ಅಂಗಡಿ ಭದ್ರತೆ",
        subsections: [
          { name: "Entry", nameKn: "ಪ್ರವೇಶ" },
          { name: "Exit", nameKn: "ನಿರ್ಗಮನ" },
          { name: "Loss Prevention", nameKn: "ನಷ್ಟ ತಡೆ" },
        ],
      },
    ],
  },
  {
    name: "Housekeeping",
    nameKn: "ಮನೆ ನಿರ್ವಹಣೆ",
    sections: [
      {
        name: "Facility Management",
        nameKn: "ಸೌಲಭ್ಯ ನಿರ್ವಹಣೆ",
        subsections: [
          { name: "Cleaning", nameKn: "ಸ್ವಚ್ಛತೆ" },
          { name: "Maintenance", nameKn: "ನಿರ್ವಹಣೆ" },
        ],
      },
    ],
  },
  {
    name: "Administration",
    nameKn: "ಆಡಳಿತ",
    sections: [
      {
        name: "Store Operations",
        nameKn: "ಅಂಗಡಿ ಕಾರ್ಯಾಚರಣೆ",
        subsections: [
          { name: "Store Management", nameKn: "ಅಂಗಡಿ ನಿರ್ವಹಣೆ" },
          { name: "Floor Management", nameKn: "ಮಹಡಿ ನಿರ್ವಹಣೆ" },
        ],
      },
    ],
  },
  {
    name: "IT",
    nameKn: "ಮಾಹಿತಿ ತಂತ್ರಜ್ಞಾನ",
    sections: [
      {
        name: "Technical Support",
        nameKn: "ತಾಂತ್ರಿಕ ಬೆಂಬಲ",
        subsections: [
          { name: "Hardware", nameKn: "ಹಾರ್ಡ್‌ವೇರ್" },
          { name: "Software", nameKn: "ಸಾಫ್ಟ್‌ವೇರ್" },
          { name: "Network", nameKn: "ನೆಟ್‌ವರ್ಕ್" },
        ],
      },
    ],
  },
  {
    name: "Marketing",
    nameKn: "ಮಾರ್ಕೆಟಿಂಗ್",
    sections: [
      {
        name: "Promotions",
        nameKn: "ಪ್ರಚಾರಗಳು",
        subsections: [
          { name: "Digital Marketing", nameKn: "ಡಿಜಿಟಲ್ ಮಾರ್ಕೆಟಿಂಗ್" },
          { name: "Campaigns", nameKn: "ಪ್ರಚಾರಾಂದೋಲನಗಳು" },
          { name: "Events", nameKn: "ಕಾರ್ಯಕ್ರಮಗಳು" },
        ],
      },
    ],
  },
  {
    name: "E-commerce",
    nameKn: "ಇ-ಕಾಮರ್ಸ್",
    sections: [
      {
        name: "Online Sales",
        nameKn: "ಆನ್‌ಲೈನ್ ಮಾರಾಟ",
        subsections: [
          { name: "Order Processing", nameKn: "ಆರ್ಡರ್ ಪ್ರಕ್ರಿಯೆ" },
          { name: "Packing", nameKn: "ಪ್ಯಾಕಿಂಗ್" },
          { name: "Dispatch", nameKn: "ರವಾನೆ" },
        ],
      },
    ],
  },
];

export type CatalogResult = {
  departmentsCreated: number;
  departmentsUpdated: number;
  sectionsCreated: number;
  subsectionsCreated: number;
};

/**
 * Inserts the catalogue without touching existing departments or creating
 * duplicates. Existing records keep their IDs (and therefore employee links).
 */
export async function seedTextileCatalog(prisma: PrismaClient): Promise<CatalogResult> {
  const result: CatalogResult = {
    departmentsCreated: 0,
    departmentsUpdated: 0,
    sectionsCreated: 0,
    subsectionsCreated: 0,
  };

  for (let departmentIndex = 0; departmentIndex < TEXTILE_CATALOG.length; departmentIndex++) {
    const seed = TEXTILE_CATALOG[departmentIndex];
    const existing = await prisma.department.findUnique({ where: { name: seed.name } });
    const department = existing
      ? await prisma.department.update({
          where: { id: existing.id },
          data: { nameKn: existing.nameKn ?? seed.nameKn, sortOrder: existing.sortOrder || departmentIndex + 1 },
        })
      : await prisma.department.create({
          data: { name: seed.name, nameKn: seed.nameKn, sortOrder: departmentIndex + 1 },
        });
    if (existing) result.departmentsUpdated += 1;
    else result.departmentsCreated += 1;

    for (let sectionIndex = 0; sectionIndex < seed.sections.length; sectionIndex++) {
      const sectionSeed = seed.sections[sectionIndex];
      const existingSection = await prisma.employeeSection.findFirst({
        where: { name: sectionSeed.name, departmentId: department.id },
      });
      const section = existingSection
        ? await prisma.employeeSection.update({
            where: { id: existingSection.id },
            data: { nameKn: existingSection.nameKn ?? sectionSeed.nameKn, sortOrder: existingSection.sortOrder || sectionIndex + 1 },
          })
        : await prisma.employeeSection.create({
            data: {
              name: sectionSeed.name,
              nameKn: sectionSeed.nameKn,
              departmentId: department.id,
              sortOrder: sectionIndex + 1,
            },
          });
      if (!existingSection) result.sectionsCreated += 1;

      for (let subsectionIndex = 0; subsectionIndex < sectionSeed.subsections.length; subsectionIndex++) {
        const subsectionSeed = sectionSeed.subsections[subsectionIndex];
        const existingSubsection = await prisma.subsection.findFirst({
          where: { name: subsectionSeed.name, sectionId: section.id },
        });
        if (existingSubsection) {
          if (!existingSubsection.nameKn) {
            await prisma.subsection.update({
              where: { id: existingSubsection.id },
              data: { nameKn: subsectionSeed.nameKn },
            });
          }
          continue;
        }
        await prisma.subsection.create({
          data: {
            name: subsectionSeed.name,
            nameKn: subsectionSeed.nameKn,
            sectionId: section.id,
            sortOrder: subsectionIndex + 1,
          },
        });
        result.subsectionsCreated += 1;
      }
    }
  }

  return result;
}
