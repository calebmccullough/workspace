type FamilyMember<Id> = {
  readonly id: Id;
  readonly projectId: string;
  readonly archivedAt: unknown;
  readonly deletedAt: unknown;
};
type Candidate<Id> = {
  readonly id: Id;
  readonly lineage: { readonly relationshipToParent: unknown };
};

/** Off-screen settled threads are still candidates; retired or reassigned threads have lost the role. */
export function resolveWorkspaceMain<Id extends string>(
  projectId: string,
  preferred: Id | null,
  family: ReadonlyArray<FamilyMember<Id>>,
  ordered: ReadonlyArray<Candidate<Id>>,
): Id | null {
  if (
    preferred &&
    family.some(
      (t) =>
        t.id === preferred &&
        t.projectId === projectId &&
        t.archivedAt == null &&
        t.deletedAt == null,
    )
  )
    return preferred;
  return ordered.find((t) => t.lineage.relationshipToParent === null)?.id ?? ordered[0]?.id ?? null;
}
