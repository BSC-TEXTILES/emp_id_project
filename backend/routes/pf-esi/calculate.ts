import { NextRequest } from "next/server";
import { z } from "zod";
import { handler, json, parseJson, requireApiUser } from "../../lib/http";

const MAX_WAGE = 100_000_000; // ₹10 crore: far above any monthly wage, rejects garbage

const schema = z.object({
  basicPay: z.coerce.number().finite().min(0).max(MAX_WAGE).default(0),
  grossPay: z.coerce.number().finite().min(0).max(MAX_WAGE).default(0),
});

const STATUTORY = {
  pf: {
    employeeRate: 12.0,
    employerRate: 12.0,
    wageCeiling: 15000,
  },
  esi: {
    employeeRate: 0.75,
    employerRate: 3.25,
    grossWageLimit: 21000,
  },
};

export const POST = handler(async (req: NextRequest) => {
  await requireApiUser("pf_esi.view");
  const { basicPay, grossPay } = schema.parse(await parseJson(req));

  const pfWage = Math.min(basicPay, STATUTORY.pf.wageCeiling);
  const employeePf = Math.round((pfWage * STATUTORY.pf.employeeRate) / 100);
  const employerEpf = Math.round((pfWage * 3.67) / 100);
  const employerEps = Math.round((pfWage * 8.33) / 100);
  const employerPfTotal = employerEpf + employerEps;

  const isEsiEligible = grossPay > 0 && grossPay <= STATUTORY.esi.grossWageLimit;
  const employeeEsi = isEsiEligible ? Math.ceil((grossPay * STATUTORY.esi.employeeRate) / 100) : 0;
  const employerEsi = isEsiEligible ? Math.ceil((grossPay * STATUTORY.esi.employerRate) / 100) : 0;

  return json({
    pf: {
      basicPay,
      pfWage,
      employeeContribution: employeePf,
      employerEpf,
      employerEps,
      employerTotal: employerPfTotal,
      totalContribution: employeePf + employerPfTotal,
    },
    esi: {
      grossPay,
      isEligible: isEsiEligible,
      employeeContribution: employeeEsi,
      employerContribution: employerEsi,
      totalContribution: employeeEsi + employerEsi,
    },
    statutoryRates: STATUTORY,
  });
});
