/** Shared, client-safe types for the registration and employee forms. */

export type NamedOption = { id: number; name: string; nameKn?: string | null };

export type RegistrationOptions = {
  departments: (NamedOption & { storeId: number | null; floorId: number | null })[];
  sections: (NamedOption & { departmentId: number | null })[];
  subsections: (NamedOption & { sectionId: number })[];
  floors: { id: number; name: string; locationId: number }[];
  designations: NamedOption[];
  locations: (NamedOption & { code: string })[];
  employmentTypes: NamedOption[];
  reportingManagers: NamedOption[];
};
