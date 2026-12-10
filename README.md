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