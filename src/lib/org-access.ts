import type { createServiceClient } from "@/lib/supabase/service";

/** The part of an org_members row that decides who may change it. */
export interface MemberScope {
  section_id: string | null;
  section_role: string;
  is_org_chief: boolean;
}

/**
 * A section chief manages the members of their own section, and nobody who
 * outranks or equals them: not the head of department, not another chief.
 */
export function canSectionChiefManage(target: MemberScope, ownSectionId: string | null): boolean {
  if (!ownSectionId) return false;
  if (target.is_org_chief || target.section_role === "section_chief") return false;
  return target.section_id === ownSectionId;
}

/** Whether a section id taken from a request really is one of this org's. */
export async function sectionInOrg(
  service: ReturnType<typeof createServiceClient>,
  sectionId: string,
  orgId: string,
): Promise<boolean> {
  const { data } = await service
    .from("org_sections")
    .select("id")
    .eq("id", sectionId)
    .eq("org_id", orgId)
    .maybeSingle();
  return !!data;
}
