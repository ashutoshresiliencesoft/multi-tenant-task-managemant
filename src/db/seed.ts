import process from 'node:process';
import { and, eq } from 'drizzle-orm';
import { closeDb, db } from './index.js';
import { organizations } from './schema/organizations.js';
import { tasks } from './schema/tasks.js';
import { teamMembers } from './schema/team-member.js';
import { teams } from './schema/teams.js';
import { users } from './schema/users.js';
import { hashPassword } from '../lib/password.js';

type OrgSeed = {
    key: string;
    name: string;
    email: string | null;
    status: 'ACTIVE' | 'INACTIVE';
};

type UserSeed = {
    key: string;
    orgKey: string;
    name: string;
    email: string;
    role: 'ORG_ADMIN' | 'MANAGER' | 'MEMBER';
    status: 'ACTIVE' | 'INACTIVE';
};

type TeamSeed = {
    key: string;
    orgKey: string;
    name: string;
    description: string | null;
    managerKey: string | null;
};

type TeamMemberSeed = {
    teamKey: string;
    userKey: string;
};

type TaskSeed = {
    orgKey: string;
    teamKey: string;
    title: string;
    description: string | null;
    createdByKey: string;
    assignedToKey: string | null;
    status: 'todo' | 'progress' | 'completed';
    dueOffsetDays: number | null;
};

const DUMMY_ORGS: OrgSeed[] = [
    {
        key: 'meridian',
        name: 'Meridian Build Group',
        email: 'ops@meridianbuild.com',
        status: 'ACTIVE',
    },
    {
        key: 'nova',
        name: 'Nova Cloud Systems',
        email: 'hello@novacloud.io',
        status: 'ACTIVE',
    },
    {
        key: 'legacy',
        name: 'Legacy Works Co',
        email: 'contact@legacyworks.example',
        status: 'INACTIVE',
    },
];

const DUMMY_USERS: UserSeed[] = [
    // Meridian Build Group
    {
        key: 'meridian-admin',
        orgKey: 'meridian',
        name: 'Sarah Jenkins',
        email: 'sarah.jenkins@meridianbuild.com',
        role: 'ORG_ADMIN',
        status: 'ACTIVE',
    },
    {
        key: 'meridian-mgr-1',
        orgKey: 'meridian',
        name: 'Marcus Cole',
        email: 'marcus.cole@meridianbuild.com',
        role: 'MANAGER',
        status: 'ACTIVE',
    },
    {
        key: 'meridian-mgr-2',
        orgKey: 'meridian',
        name: 'Priya Nair',
        email: 'priya.nair@meridianbuild.com',
        role: 'MANAGER',
        status: 'ACTIVE',
    },
    {
        key: 'meridian-mem-1',
        orgKey: 'meridian',
        name: 'Elena Vance',
        email: 'elena.vance@meridianbuild.com',
        role: 'MEMBER',
        status: 'ACTIVE',
    },
    {
        key: 'meridian-mem-2',
        orgKey: 'meridian',
        name: 'David Kim',
        email: 'david.kim@meridianbuild.com',
        role: 'MEMBER',
        status: 'ACTIVE',
    },
    {
        key: 'meridian-mem-3',
        orgKey: 'meridian',
        name: 'Liam Patel',
        email: 'liam.patel@meridianbuild.com',
        role: 'MEMBER',
        status: 'ACTIVE',
    },
    {
        key: 'meridian-mem-inactive',
        orgKey: 'meridian',
        name: 'Hannah Brooks',
        email: 'hannah.brooks@meridianbuild.com',
        role: 'MEMBER',
        status: 'INACTIVE',
    },
    // Nova Cloud Systems
    {
        key: 'nova-admin',
        orgKey: 'nova',
        name: 'Aarav Sharma',
        email: 'aarav.sharma@novacloud.io',
        role: 'ORG_ADMIN',
        status: 'ACTIVE',
    },
    {
        key: 'nova-mgr-1',
        orgKey: 'nova',
        name: 'Chloe Bennett',
        email: 'chloe.bennett@novacloud.io',
        role: 'MANAGER',
        status: 'ACTIVE',
    },
    {
        key: 'nova-mem-1',
        orgKey: 'nova',
        name: 'Noah Alvarez',
        email: 'noah.alvarez@novacloud.io',
        role: 'MEMBER',
        status: 'ACTIVE',
    },
    {
        key: 'nova-mem-2',
        orgKey: 'nova',
        name: 'Maya Lin',
        email: 'maya.lin@novacloud.io',
        role: 'MEMBER',
        status: 'ACTIVE',
    },
    // Legacy Works Co
    {
        key: 'legacy-admin',
        orgKey: 'legacy',
        name: 'Owen Grant',
        email: 'owen.grant@legacyworks.example',
        role: 'ORG_ADMIN',
        status: 'ACTIVE',
    },
];

const DUMMY_TEAMS: TeamSeed[] = [
    {
        key: 'meridian-structural',
        orgKey: 'meridian',
        name: 'Structural Crew',
        description: 'Concrete, rebar, and pier inspections',
        managerKey: 'meridian-mgr-1',
    },
    {
        key: 'meridian-site-ops',
        orgKey: 'meridian',
        name: 'Site Operations',
        description: 'Logistics, crane scheduling, and site access',
        managerKey: 'meridian-mgr-2',
    },
    {
        key: 'meridian-safety',
        orgKey: 'meridian',
        name: 'Safety & Compliance',
        description: 'Site audits and OSHA compliance checklists',
        managerKey: null,
    },
    {
        key: 'nova-platform',
        orgKey: 'nova',
        name: 'Platform Engineering',
        description: 'Core APIs, identity, and database reliability',
        managerKey: 'nova-mgr-1',
    },
    {
        key: 'nova-reliability',
        orgKey: 'nova',
        name: 'Customer Reliability',
        description: 'Enterprise SLA monitoring and incident triage',
        managerKey: 'nova-mgr-1',
    },
];

const DUMMY_TEAM_MEMBERS: TeamMemberSeed[] = [
    { teamKey: 'meridian-structural', userKey: 'meridian-mem-1' },
    { teamKey: 'meridian-structural', userKey: 'meridian-mem-2' },
    { teamKey: 'meridian-site-ops', userKey: 'meridian-mem-2' },
    { teamKey: 'meridian-site-ops', userKey: 'meridian-mem-3' },
    { teamKey: 'meridian-safety', userKey: 'meridian-mem-1' },
    { teamKey: 'meridian-safety', userKey: 'meridian-mem-inactive' },
    { teamKey: 'nova-platform', userKey: 'nova-mem-1' },
    { teamKey: 'nova-platform', userKey: 'nova-mem-2' },
    { teamKey: 'nova-reliability', userKey: 'nova-mem-2' },
];

const DUMMY_TASKS: TaskSeed[] = [
    {
        orgKey: 'meridian',
        teamKey: 'meridian-structural',
        title: 'Verify rebar spacing on Pier 4',
        description: 'Confirm #6 vertical bar spacing matches drawing S-204.',
        createdByKey: 'meridian-mgr-1',
        assignedToKey: 'meridian-mem-1',
        status: 'progress',
        dueOffsetDays: 2,
    },
    {
        orgKey: 'meridian',
        teamKey: 'meridian-structural',
        title: 'Inspect concrete pour batch #12',
        description: 'Record slump test values and cure cylinder labels.',
        createdByKey: 'meridian-mgr-1',
        assignedToKey: 'meridian-mem-2',
        status: 'todo',
        dueOffsetDays: 4,
    },
    {
        orgKey: 'meridian',
        teamKey: 'meridian-structural',
        title: 'Submit foundation load sign-off',
        description: 'Upload signed structural engineer certificate for Sector B.',
        createdByKey: 'meridian-mgr-1',
        assignedToKey: 'meridian-mem-1',
        status: 'completed',
        dueOffsetDays: -2,
    },
    {
        orgKey: 'meridian',
        teamKey: 'meridian-structural',
        title: 'Order replacement laser levels',
        description: 'Two rotary units need recalibration or replacement.',
        createdByKey: 'meridian-mgr-1',
        assignedToKey: null,
        status: 'todo',
        dueOffsetDays: null,
    },
    {
        orgKey: 'meridian',
        teamKey: 'meridian-site-ops',
        title: 'Coordinate crane delivery schedule',
        description: 'Confirm road closure permit and staging pad clearance.',
        createdByKey: 'meridian-mgr-2',
        assignedToKey: 'meridian-mem-3',
        status: 'progress',
        dueOffsetDays: 1,
    },
    {
        orgKey: 'meridian',
        teamKey: 'meridian-site-ops',
        title: 'Update west gate access roster',
        description: 'Sync active subcontractor badges with gate security.',
        createdByKey: 'meridian-mgr-2',
        assignedToKey: 'meridian-mem-2',
        status: 'completed',
        dueOffsetDays: -1,
    },
    {
        orgKey: 'nova',
        teamKey: 'nova-platform',
        title: 'Migrate auth tokens to short-lived JWTs',
        description: 'Add refresh token rotation and revoke list support.',
        createdByKey: 'nova-mgr-1',
        assignedToKey: 'nova-mem-1',
        status: 'progress',
        dueOffsetDays: 3,
    },
    {
        orgKey: 'nova',
        teamKey: 'nova-platform',
        title: 'Add Postgres connection pool metrics',
        description: 'Expose active, idle, and waiting client gauges.',
        createdByKey: 'nova-mgr-1',
        assignedToKey: 'nova-mem-2',
        status: 'todo',
        dueOffsetDays: 5,
    },
    {
        orgKey: 'nova',
        teamKey: 'nova-platform',
        title: 'Archive Q4 incident postmortems',
        description: 'Tag action items and verify all follow-up tickets exist.',
        createdByKey: 'nova-mgr-1',
        assignedToKey: 'nova-mem-1',
        status: 'completed',
        dueOffsetDays: -3,
    },
    {
        orgKey: 'nova',
        teamKey: 'nova-reliability',
        title: 'Review enterprise SLA alert thresholds',
        description: 'Tighten P99 latency paging policy for multi-tenant API.',
        createdByKey: 'nova-mgr-1',
        assignedToKey: 'nova-mem-2',
        status: 'todo',
        dueOffsetDays: 6,
    },
];

function dateFromOffsetDays(days: number | null): Date | null {
    if (days === null) {
        return null;
    }
    const date = new Date();
    date.setUTCHours(17, 0, 0, 0);
    date.setUTCDate(date.getUTCDate() + days);
    return date;
}

function getRequiredId(map: Map<string, number>, key: string, label: string): number {
    const id = map.get(key);
    if (id === undefined) {
        throw new Error(`Missing seeded ${label} for key "${key}"`);
    }
    return id;
}

async function seedPlatformAdmin(): Promise<void> {
    const adminName = process.env['PLATFORM_ADMIN_NAME'] ?? 'Platform Admin';
    const adminEmail = process.env['PLATFORM_ADMIN_EMAIL'] ?? 'admin@platform.local';
    const adminPassword = process.env['PLATFORM_ADMIN_PASSWORD'] ?? 'Admin@123456';

    const [existingAdmin] = await db
        .select({
            id: users.id,
            organizationId: users.organizationId,
            name: users.name,
            email: users.email,
            role: users.role,
            status: users.status,
        })
        .from(users)
        .where(eq(users.email, adminEmail))
        .limit(1);

    if (existingAdmin) {
        console.log('Platform admin already exists:', existingAdmin);
        return;
    }

    const [createdAdmin] = await db
        .insert(users)
        .values({
            organizationId: null,
            name: adminName,
            email: adminEmail,
            password: hashPassword(adminPassword),
            role: 'PLATFORM_ADMIN',
            status: 'ACTIVE',
        })
        .returning({
            id: users.id,
            organizationId: users.organizationId,
            name: users.name,
            email: users.email,
            role: users.role,
            status: users.status,
        });

    console.log('Seeded platform admin:', createdAdmin);
}

async function seedDummyData(): Promise<void> {
    const defaultUserPassword = process.env['SEED_USER_PASSWORD'] ?? 'Password@123';
    const orgIds = new Map<string, number>();
    const userIds = new Map<string, number>();
    const teamIds = new Map<string, number>();

    let createdOrgs = 0;
    for (const org of DUMMY_ORGS) {
        const [existing] = await db
            .select({ id: organizations.id })
            .from(organizations)
            .where(eq(organizations.name, org.name))
            .limit(1);

        if (existing) {
            orgIds.set(org.key, existing.id);
            continue;
        }

        const [inserted] = await db
            .insert(organizations)
            .values({
                name: org.name,
                email: org.email,
                status: org.status,
            })
            .returning({ id: organizations.id });

        if (inserted) {
            orgIds.set(org.key, inserted.id);
            createdOrgs += 1;
        }
    }

    let createdUsers = 0;
    for (const user of DUMMY_USERS) {
        const [existing] = await db
            .select({ id: users.id })
            .from(users)
            .where(eq(users.email, user.email))
            .limit(1);

        if (existing) {
            userIds.set(user.key, existing.id);
            continue;
        }

        const organizationId = getRequiredId(orgIds, user.orgKey, 'organization');
        const [inserted] = await db
            .insert(users)
            .values({
                organizationId,
                name: user.name,
                email: user.email,
                password: hashPassword(defaultUserPassword),
                role: user.role,
                status: user.status,
            })
            .returning({ id: users.id });

        if (inserted) {
            userIds.set(user.key, inserted.id);
            createdUsers += 1;
        }
    }

    let createdTeams = 0;
    for (const team of DUMMY_TEAMS) {
        const organizationId = getRequiredId(orgIds, team.orgKey, 'organization');
        const [existing] = await db
            .select({ id: teams.id })
            .from(teams)
            .where(and(eq(teams.organizationId, organizationId), eq(teams.name, team.name)))
            .limit(1);

        if (existing) {
            teamIds.set(team.key, existing.id);
            continue;
        }

        const managerId =
            team.managerKey === null
                ? null
                : getRequiredId(userIds, team.managerKey, 'user');

        const [inserted] = await db
            .insert(teams)
            .values({
                organizationId,
                name: team.name,
                description: team.description,
                managerId,
            })
            .returning({ id: teams.id });

        if (inserted) {
            teamIds.set(team.key, inserted.id);
            createdTeams += 1;
        }
    }

    let createdMemberships = 0;
    for (const membership of DUMMY_TEAM_MEMBERS) {
        const teamId = getRequiredId(teamIds, membership.teamKey, 'team');
        const userId = getRequiredId(userIds, membership.userKey, 'user');

        const [inserted] = await db
            .insert(teamMembers)
            .values({ teamId, userId })
            .onConflictDoNothing({ target: [teamMembers.teamId, teamMembers.userId] })
            .returning({ id: teamMembers.id });

        if (inserted) {
            createdMemberships += 1;
        }
    }

    let createdTasks = 0;
    for (const task of DUMMY_TASKS) {
        const organizationId = getRequiredId(orgIds, task.orgKey, 'organization');
        const teamId = getRequiredId(teamIds, task.teamKey, 'team');

        const [existing] = await db
            .select({ id: tasks.id })
            .from(tasks)
            .where(
                and(
                    eq(tasks.organizationId, organizationId),
                    eq(tasks.teamId, teamId),
                    eq(tasks.title, task.title),
                ),
            )
            .limit(1);

        if (existing) {
            continue;
        }

        const createdBy = getRequiredId(userIds, task.createdByKey, 'user');
        const assignedTo =
            task.assignedToKey === null
                ? null
                : getRequiredId(userIds, task.assignedToKey, 'user');

        const [inserted] = await db
            .insert(tasks)
            .values({
                organizationId,
                teamId,
                title: task.title,
                description: task.description,
                createdBy,
                assignedTo,
                status: task.status,
                dueDate: dateFromOffsetDays(task.dueOffsetDays),
            })
            .returning({ id: tasks.id });

        if (inserted) {
            createdTasks += 1;
        }
    }

    console.log('Dummy data seed summary:', {
        organizationsInserted: createdOrgs,
        usersInserted: createdUsers,
        teamsInserted: createdTeams,
        teamMembersInserted: createdMemberships,
        tasksInserted: createdTasks,
    });

    console.log('Seeded users (log in via POST /api/auth/login with password Password@123):');
    for (const user of DUMMY_USERS) {
        const id = userIds.get(user.key);
        console.log(`  id=${id} | ${user.role.padEnd(9)} | ${user.status.padEnd(8)} | ${user.email}`);
    }
}

try {
    await seedPlatformAdmin();
    await seedDummyData();
} catch (error) {
    console.error('Failed to seed database:', error);
    process.exitCode = 1;
} finally {
    await closeDb();
}
