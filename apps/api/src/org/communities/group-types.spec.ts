import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { CommunityAccessService } from './community-access.service';
import { effectiveGroupTypes, legacyCategoryFor, orgKindOf, typeKeyOfGroup } from './group-types';

/** Minimal stand-in for the policy model (one document per organization). */
function policyModel() {
  const docs: Record<string, any> = {};
  const q = (v: any) => ({ select: () => q(v), lean: () => q(v), exec: async () => v });
  return {
    docs,
    findOne: (f: any) => q(docs[String(f.organizationId)] ?? null),
    updateOne: async (f: any, u: any) => {
      const k = String(f.organizationId);
      docs[k] = { ...(docs[k] ?? {}), ...u.$set };
    },
  };
}

function setup(opts: { owner?: boolean; role?: string; type?: string } = {}) {
  const org = new Types.ObjectId().toHexString();
  const user = new Types.ObjectId().toHexString();
  const audits: any[] = [];
  const pm = policyModel();
  const members = {
    isOrganizationOwner: async () => Boolean(opts.owner),
    getActorMembership: async () => ({ _id: new Types.ObjectId(), status: 'active', role: 'pastor_director' }),
    getMembershipOrNull: async () => (opts.role ? { _id: new Types.ObjectId(), status: 'active', role: opts.role } : null),
    hasPermission: async () => false,
    getOrganization: async () => ({ organizationType: opts.type ?? 'church' }),
  };
  const svc = new CommunityAccessService(pm as any, {} as any, {} as any, { create: async (d: any) => audits.push(d) } as any, members as any);
  return { svc, org, user, audits, pm };
}

describe('group types', () => {
  it('picks the preset list from the kind of organization', () => {
    expect(orgKindOf('church')).toBe('church');
    expect(orgKindOf('government_organization')).toBe('government');
    expect(orgKindOf('nonprofit_organization')).toBe('nonprofit');
    expect(orgKindOf('university')).toBe('education');
    expect(orgKindOf('mosque')).toBe('faith');
    expect(orgKindOf('other')).toBe('other');
    expect(effectiveGroupTypes('church', []).map((t) => t.label)).toEqual(['Bible Study', 'Prayer Group', 'Youth Group', 'Choir', 'Ministry', 'Small Group']);
    expect(effectiveGroupTypes('government', []).map((t) => t.label)).toContain('Child Protection');
    expect(effectiveGroupTypes('education', []).map((t) => t.label)).toEqual(['Study Group', 'Faculty Team', 'Student Association', 'Research Group', 'Training Group']);
    // No religious words for non-faith organizations.
    for (const k of ['government', 'nonprofit', 'education', 'other'] as const)
      expect(effectiveGroupTypes(k, []).map((t) => t.label).join(' ')).not.toMatch(/bible|prayer|church|ministry/i);
  });

  it('keeps older groups readable and the legacy category in step', () => {
    expect(typeKeyOfGroup({ category: 'bible_study' })).toBe('bible_study');
    expect(typeKeyOfGroup({ groupType: 'prayer_group' })).toBe('prayer_group');
    expect(typeKeyOfGroup({ typeKey: 'choir', category: 'custom' })).toBe('choir');
    expect(legacyCategoryFor('volunteer_team')).toBe('outreach');
    expect(legacyCategoryFor('faculty_team')).toBe('custom');
  });

  it('lets administrators add, rename and deactivate types, and records it', async () => {
    const { svc, org, user, audits } = setup({ owner: true, type: 'government_organization' });
    const added = await svc.saveGroupType(org, user, null, { label: 'Field Inspectors', description: 'Site visits' });
    expect(added).toMatchObject({ label: 'Field Inspectors', custom: true, active: true });
    await expect(svc.saveGroupType(org, user, null, { label: 'field inspectors' })).rejects.toBeInstanceOf(BadRequestException);
    await svc.saveGroupType(org, user, 'child_protection', { label: 'Child Welfare' });
    await svc.saveGroupType(org, user, added.key, { active: false });
    const { types } = await svc.groupTypes(org);
    expect(types.find((t) => t.key === 'child_protection')?.label).toBe('Child Welfare');
    expect(types.find((t) => t.key === added.key)?.active).toBe(false);
    expect(audits.map((a) => a.action)).toEqual(['group_type_created', 'group_type_updated', 'group_type_deactivated']);
    // A deactivated type cannot be chosen for a new group, but a group keeps its current one.
    await expect(svc.resolveGroupType(org, added.key)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.resolveGroupType(org, added.key, added.key)).resolves.toBe(added.key);
    await expect(svc.resolveGroupType(org, 'not_a_type')).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.resolveGroupType(org, 'social_services')).resolves.toBe('social_services');
  });

  it('refuses people who are not organization administrators', async () => {
    const { svc, org, user } = setup({ role: 'member' });
    await expect(svc.saveGroupType(org, user, null, { label: 'Anything' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('keeps organizations apart', async () => {
    const a = setup({ owner: true });
    await a.svc.saveGroupType(a.org, a.user, null, { label: 'Ushers' });
    const other = new Types.ObjectId().toHexString();
    const { types } = await a.svc.groupTypes(other);
    expect(types.some((t) => t.label === 'Ushers')).toBe(false);
  });
});
