# Overview

The Application is a simple multi-tenant saas platform where multiple organizations can manage their employees, teams, tasks from a single application.

## Role

The platform has four roles:
1. Platform Admin: manages all organizations(tenant) on the platform.
2. Organization Admin: manages users, teams and tasks within their organization.
3. Manager: manages assigned teams and their tasks.
4. Member: works on assigned task and update task progress.

## Application Roles and Responsibilities

### Platform Admin

- login to the platform admin dashboard.
- create new org.
- view all org.
- edit org details.
- view org information.

### Organization Admin

- view org dashboard.
- update org details.
- create, edit and deactivate users.
- assign user roles (manager and member).
- create, edit and delete teams.
- assign managers to teams.
- add and remove team members.

### Manager

- view assigned teams.
- view team members.
- create tasks.
- assign tasks to team members.

### Member

- view assigned tasks.
- view task details.
- view subtasks.
- update task status.


## Database Schema and Tables

### 1. organizations
Stores all organizations registered on the SaaS platform.

* `id(PK)`
* `name(required)`
* `email(nullable)`
* `status(active/inactive)`
* `created_at`
* `updated_at`

### 2. users
Stores Platform Admins and all organization users.

* `id(PK)`
* `organization_id(FK, nullable)`
* `name(required)`
* `email(unique, required)`
* `password(required)`
* `role(required)`
* `status(active/inactive)`
* `created_at`
* `updated_at`

**Role values:**
* `PLATFORM_ADMIN`
* `ORG_ADMIN`
* `MANAGER`
* `MEMBER`

Platform Admin has a NULL organization_id. All other users must belong to an organization.

### 3. teams
Stores teams created by Organization Admin.

* `id(PK)`
* `organization_id(FK)`
* `name(required)`
* `description(text, nullable)`
* `manager_id(FK, nullable)`
* `created_at`
* `updated_at`

### 4. team_members
Connects users with their assigned teams.

* `id(PK)`
* `team_id(FK)`
* `user_id(FK)`
* `create_at`

`unique constraint(team_id, user_id)`

### 5. tasks

* `id(PK)`
* `organization_id(FK)`
* `team_id(FK)`
* `title(not null)`
* `description(null)`
* `created_by(FK -> user.id(role == "manager"), not null)`
* `assigned_to(FK, user.id, null)`
* `status(todo, progress, completed)`
* `due_date(null)`
* `created_at`
* `updated_at`


### ER Diagram

```mermaid
erDiagram
    ORGANIZATIONS {
        bigint id PK
        varchar name
        varchar email
        enum status
        timestamp created_at
        timestamp updated_at
    }

    USERS {
        bigint id PK
        bigint organization_id FK
        varchar name
        varchar email UK
        varchar password
        enum role
        enum status
        timestamp created_at
        timestamp updated_at
    }

    TEAMS {
        bigint id PK
        bigint organization_id FK
        varchar name
        text description
        bigint manager_id FK
        timestamp created_at
        timestamp updated_at
    }

    TEAM_MEMBERS {
        bigint id PK
        bigint team_id FK
        bigint user_id FK
        timestamp created_at
    }

    TASKS {
        bigint id PK
        bigint organization_id FK
        bigint team_id FK
        varchar title
        text description
        bigint created_by FK
        bigint assigned_to FK
        enum status
        timestamp due_date
        timestamp created_at
        timestamp updated_at
    }

    ORGANIZATIONS ||--o{ USERS : has
    ORGANIZATIONS ||--o{ TEAMS : owns
    ORGANIZATIONS ||--o{ TASKS : owns

    USERS o|--o{ TEAMS : manages

    TEAMS ||--o{ TEAM_MEMBERS : contains
    USERS ||--o{ TEAM_MEMBERS : belongs_to

    TEAMS ||--o{ TASKS : contains

    USERS ||--o{ TASKS : owns
```

## API Endpoints

Base URL: `http://localhost:3000` (configurable via `PORT` in `.env`).

### Request Headers

All `/api/*` endpoints require:

```http
Content-Type: application/json
x-user-id: <user_id>
```

> **Note (Dev/MVP):** `x-user-id` is a temporary header used to identify the active user from the `users` table (must have status `ACTIVE`). Replace with real authentication before production.

---

### Health Check

| Method | Endpoint | Roles | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | Public | Returns `{ "status": "ok" }` |

---

### Organizations (`/api/organizations`)

| Method | Endpoint | Roles | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/organizations` | `PLATFORM_ADMIN` | List all organizations |
| `POST` | `/api/organizations` | `PLATFORM_ADMIN` | Create a new organization |
| `GET` | `/api/organizations/me` | `ORG_ADMIN`, `MANAGER`, `MEMBER` | Get current user's organization + dashboard summary counts |
| `GET` | `/api/organizations/:id` | `PLATFORM_ADMIN`, `ORG_ADMIN` (own org) | Get organization by ID |
| `PATCH` | `/api/organizations/:id` | `PLATFORM_ADMIN`, `ORG_ADMIN` (own org) | Update organization details |

**`POST /api/organizations`** body:
```json
{
  "name": "Meridian Build Group",
  "email": "ops@meridianbuild.com",
  "status": "ACTIVE"
}
```
(`email` and `status` are optional; `status` is `"ACTIVE"` or `"INACTIVE"`.)

**`GET /api/organizations/me`** response:
```json
{
  "organization": { "id": 1, "name": "Meridian Build Group", "email": "ops@meridianbuild.com", "status": "ACTIVE" },
  "summary": { "totalUsers": 5, "totalTeams": 3, "totalTasks": 5, "activeTasks": 4 }
}
```

**`PATCH /api/organizations/:id`** body (all fields optional):
```json
{
  "name": "New Name",
  "email": "new@email.com",
  "status": "INACTIVE"
}
```

---

### Users (`/api/users`)

User responses never include `password`.

| Method | Endpoint | Roles | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/users` | `ORG_ADMIN`, `MANAGER` | List users in own organization. Optional query: `?role=ORG_ADMIN\|MANAGER\|MEMBER` |
| `POST` | `/api/users` | `ORG_ADMIN`, `PLATFORM_ADMIN` | Create a user (`ORG_ADMIN` can only assign `MANAGER` or `MEMBER`) |
| `PATCH` | `/api/users/:id` | `ORG_ADMIN` | Edit user `name`, `role`, or `status` in own organization |

**`POST /api/users`** body:
```json
{
  "name": "Elena Vance",
  "email": "elena@meridianbuild.com",
  "password": "password123",
  "role": "MEMBER",
  "organizationId": 1
}
```
(`role` defaults to `"MEMBER"`; `organizationId` is only needed when called by `PLATFORM_ADMIN`.)

**`PATCH /api/users/:id`** body (all fields optional):
```json
{
  "name": "Elena Vance",
  "role": "MANAGER",
  "status": "INACTIVE"
}
```

---

### Teams & Team Members (`/api/teams`)

| Method | Endpoint | Roles | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/teams` | `ORG_ADMIN`, `MANAGER`, `MEMBER` | List teams (`ORG_ADMIN`: all org teams, `MANAGER`: managed teams, `MEMBER`: joined teams) |
| `POST` | `/api/teams` | `ORG_ADMIN` | Create a team in own organization |
| `PATCH` | `/api/teams/:id` | `ORG_ADMIN` | Edit team details or assign/unassign manager |
| `DELETE` | `/api/teams/:id` | `ORG_ADMIN` | Delete a team in own organization |
| `GET` | `/api/teams/:id/members` | `ORG_ADMIN`, `MANAGER`, `MEMBER` | List members of a team |
| `POST` | `/api/teams/:id/members` | `ORG_ADMIN` | Add a user to a team |
| `DELETE` | `/api/teams/:id/members/:userId` | `ORG_ADMIN` | Remove a user from a team |

**`POST /api/teams`** / **`PATCH /api/teams/:id`** body:
```json
{
  "name": "Structural Crew",
  "description": "Concrete, rebar, and pier inspections",
  "managerId": 1
}
```
(`description` and `managerId` are optional / nullable.)

**`POST /api/teams/:id/members`** body:
```json
{
  "userId": 2
}
```

---

### Tasks (`/api/tasks`)

| Method | Endpoint | Roles | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/tasks` | `ORG_ADMIN`, `MANAGER`, `MEMBER` | List tasks (`ORG_ADMIN`: all org tasks, `MANAGER`: tasks in managed teams, `MEMBER`: tasks assigned to self). Optional queries: `?status=todo\|progress\|completed`, `?teamId=<id>` |
| `GET` | `/api/tasks/:id` | `ORG_ADMIN`, `MANAGER`, `MEMBER` | Get a single task by ID |
| `POST` | `/api/tasks` | `MANAGER` | Create and optionally assign a task in a managed team |
| `PATCH` | `/api/tasks/:id` | `MANAGER`, `MEMBER` | Update a task (`MEMBER` can only update `status` on assigned tasks) |

**`POST /api/tasks`** body:
```json
{
  "teamId": 1,
  "title": "Verify rebar spacing on Pier 4",
  "description": "Confirm #6 vertical bar spacing matches drawing S-204.",
  "assignedTo": 2,
  "dueDate": "2026-12-22T17:00:00.000Z"
}
```
(`description`, `assignedTo`, and `dueDate` are optional / nullable. `dueDate` must be an ISO 8601 datetime string.)

**`PATCH /api/tasks/:id`** body:
- As `MEMBER`:
```json
{
  "status": "progress"
}
```
- As `MANAGER` (all fields optional):
```json
{
  "title": "Updated title",
  "description": "Updated notes",
  "assignedTo": 3,
  "status": "completed",
  "dueDate": "2026-12-23T17:00:00.000Z"
}
```
