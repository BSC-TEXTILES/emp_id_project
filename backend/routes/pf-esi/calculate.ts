import { NextRequest } from "next/server";
import { handler, json } from "../../lib/http";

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
  const body = (await req.json()) as any;
  const basicPay = Number(body.basicPay || 0);
  const grossPay = Number(body.grossPay || 0);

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
