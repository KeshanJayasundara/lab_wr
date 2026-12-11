import { prisma } from "@/lib/prisma";
import type { PrivateQuotation } from "@prisma/client";
import type { TestReportParameter, TestReportStandard } from "@/lib/testReportTypes";

// The parameters of a private-sample bill with their unit and tolerance limits, taken from the Test Pricing list.
//   bill lines  -> parameter names (what the customer paid for, in the bill's order)
//   unit        -> Test Management (TestParameter.unit)
//   limits      -> the "standard" columns typed beside the price (PrivateParameterLimit), of the bill's price category
// Only the server calls this.

export type BillParameters = {
  parameters: Omit<TestReportParameter, "result" | "method">[];
  standards: (TestReportStandard & { used: boolean })[]; // used = at least one parameter of this bill has a limit for it
};

export async function loadBillParameters(q: Pick<PrivateQuotation, "lines" | "category">): Promise<BillParameters> {
  const names: string[] = [];
  if (Array.isArray(q.lines)) {
    for (const l of q.lines as unknown[]) {
      const n = typeof (l as { name?: unknown })?.name === "string" ? (l as { name: string }).name.trim() : "";
      if (n && !names.some((x) => x.toLowerCase() === n.toLowerCase())) names.push(n);
    }
  }

  const standardRows = await prisma.privateStandard.findMany({
    select: { id: true, name: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
  if (names.length === 0) return { parameters: [], standards: standardRows.map((s) => ({ ...s, used: false })) };

  const params = await prisma.testParameter.findMany({
    where: { OR: names.map((n) => ({ name: { equals: n, mode: "insensitive" as const } })) },
    select: { id: true, name: true, unit: true },
  });
  const byName = new Map(params.map((p) => [p.name.toLowerCase(), p]));

  // limits of these parameters inside the bill's price category (all categories when the bill has none saved)
  const prices = params.length
    ? await prisma.privateParameterPrice.findMany({
        where: {
          parameterId: { in: params.map((p) => p.id) },
          ...(q.category ? { category: { name: q.category } } : {}),
        },
        select: { parameterId: true, limits: { select: { standardId: true, value: true } } },
        orderBy: { createdAt: "asc" },
      })
    : [];
  const limitsOf = new Map<string, Record<string, string>>();
  for (const pr of prices) {
    const map = limitsOf.get(pr.parameterId) ?? {};
    for (const l of pr.limits) if (l.value.trim() && !map[l.standardId]) map[l.standardId] = l.value.trim();
    limitsOf.set(pr.parameterId, map);
  }

  const usedStd = new Set<string>();
  const parameters = names.map((n) => {
    const p = byName.get(n.toLowerCase());
    const limits = p ? limitsOf.get(p.id) ?? {} : {};
    Object.keys(limits).forEach((id) => usedStd.add(id));
    return { name: p?.name ?? n, unit: p?.unit?.trim() ?? "", limits };
  });

  return { parameters, standards: standardRows.map((s) => ({ ...s, used: usedStd.has(s.id) })) };
}