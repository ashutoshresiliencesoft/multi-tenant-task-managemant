# Authentication & API Integration Guide (React Native / UI)

This document describes the authentication flow, role-based architecture, and API contracts for the **Multi-Tenant Task Management API**. It is written so both developers and AI coding assistants can implement the frontend (React Native with `expo-secure-store` + `@react-native-async-storage/async-storage`) accurately.

---

## 1. Architecture & Role Hierarchy

Organizations share one database; all tenant data (`users`, `teams`, `team_members`, `tasks`) is strictly scoped by `organizationId`.

There is **no public self-registration** (`POST /api/auth/register` does not exist). Accounts are provisioned top-down:

| Role | `organizationId` / `organization` | Responsibilities |
| --- | --- | --- |
| `PLATFORM_ADMIN` | `null` | Creates & manages organizations (`POST/GET/PATCH /api/organizations`), creates each org's `ORG_ADMIN` (`POST /api/users`), lists org users (`GET /api/users?organizationId=<id>`). |
| `ORG_ADMIN` | Own org | Creates & manages org users (`MANAGER`, `MEMBER`), creates/updates/deletes teams, assigns team managers (`managerId`), and adds/removes team members. |
| `MANAGER` | Own org | Views their managed teams, creates & updates tasks (`title`, `description`, `assignedTo`, `status`, `dueDate`) in their managed teams. |
| `MEMBER` | Own org | Views joined teams, views tasks assigned to them, updates `status` (`todo` \| `progress` \| `completed`) on their assigned tasks. |

> **Important UI routing rule:** After login or session restore, inspect `user.role` to route to the right dashboard. For `PLATFORM_ADMIN`, `organization` is always `null`.

---

## 2. Base URL & Authentication Headers

- **Local dev server:** `http://localhost:3001` (from `.env` `PORT=3001`)
  - Android emulator: `http://10.0.2.2:3001`
  - Physical device on same Wi-Fi: `http://<YOUR_MACHINE_LOCAL_IP>:3001`
- **Protected requests header:**
  ```http
  Authorization: Bearer <accessToken>
  Content-Type: application/json
  ```
- **Token types & lifetimes:**
  - `accessToken` — HS256 JWT (`type: "access"`), default **15 minutes** (`900s`). Used on all protected `/api/*` endpoints.
  - `refreshToken` — HS256 JWT (`type: "refresh"`), default **7 days** (`604800s`). Accepted **only** by `POST /api/auth/refresh`.
- **Active checks:** Every authenticated request and token refresh verifies in Postgres that both the `user` (`status === "ACTIVE"`) and their `organization` (`status === "ACTIVE"`, if non-null) are active.

---

## 3. React Native Storage & Auth Flow

### Storage Split
- **SecureStore (`expo-secure-store`)**:
  - `accessToken`
  - `refreshToken`
- **AsyncStorage (`@react-native-async-storage/async-storage`)**:
  - `user` (JSON string)
  - `organization` (JSON string or `"null"`)

### Lifecycle
1. **Login:** `POST /api/auth/login` with `{ email, password }`. Save `accessToken` & `refreshToken` in SecureStore; save `user` & `organization` in AsyncStorage.
2. **App Startup (Session Restore):**
   - Read `accessToken` from SecureStore (and cached `user`/`organization` from AsyncStorage for instant UI render).
   - Call `GET /api/auth/me` with `Authorization: Bearer <accessToken>` to verify the session and refresh `user`/`organization`.
   - If `401`, attempt `POST /api/auth/refresh` with `refreshToken`. If refresh succeeds, save the new tokens + `user`/`organization`. If refresh fails, clear storage and navigate to the Login screen.
3. **API Requests & Silent Refresh:**
   - Attach `Authorization: Bearer <accessToken>` to every protected request.
   - On `401`, call `POST /api/auth/refresh` once, update SecureStore + AsyncStorage, and retry the original request.
   - If refresh returns `401` or `403`, clear SecureStore + AsyncStorage and redirect to Login.
4. **Logout:** Call `POST /api/auth/logout` (optional for mobile), then delete `accessToken` & `refreshToken` from SecureStore and remove `user` & `organization` from AsyncStorage.

---

## 4. Auth Endpoints Reference

### `POST /api/auth/login`
Authenticate a user with email and password.

- **Auth:** None
- **Request Body:**
  ```json
  {
    "email": "sarah.jenkins@meridianbuild.com",
    "password": "Password@123"
  }
  ```
- **Response `200 OK`:**
  ```json
  {
    "accessToken": "<jwt>",
    "refreshToken": "<jwt>",
    "expiresIn": 900,
    "refreshExpiresIn": 604800,
    "user": {
      "id": 2,
      "organizationId": 1,
      "name": "Sarah Jenkins",
      "email": "sarah.jenkins@meridianbuild.com",
      "role": "ORG_ADMIN",
      "status": "ACTIVE",
      "createdAt": "2026-12-22T00:00:00.000Z",
      "updatedAt": "2026-12-22T00:00:00.000Z"
    },
    "organization": {
      "id": 1,
      "name": "Meridian Build Group",
      "email": "ops@meridianbuild.com",
      "status": "ACTIVE",
      "createdAt": "2026-12-22T00:00:00.000Z",
      "updatedAt": "2026-12-22T00:00:00.000Z"
    }
  }
  ```
  *(For `PLATFORM_ADMIN`, `user.organizationId` and `organization` are `null`.)*
- **Errors:**
  - `400` — Zod validation error
  - `401` — `{ "error": "Invalid email or password" }`
  - `403` — `{ "error": "User account is inactive" }` or `{ "error": "Organization is inactive" }`

---

### `POST /api/auth/refresh`
Exchange a valid `refreshToken` for a fresh `accessToken` + `refreshToken` pair and updated `user`/`organization`.

- **Auth:** None
- **Request Body:**
  ```json
  {
    "refreshToken": "<refresh_jwt>"
  }
  ```
- **Response `200 OK`:** Same JSON shape as `POST /api/auth/login`.
- **Errors:**
  - `400` — Validation error
  - `401` — Invalid/expired refresh token or unknown/inactive user
  - `403` — Organization is inactive

---

### `GET /api/auth/me`
Fetch the currently authenticated user and their organization.

- **Auth:** `Authorization: Bearer <accessToken>`
- **Response `200 OK`:**
  ```json
  {
    "user": { "...": "..." },
    "organization": { "...": "..." }
  }
  ```
  *(For `PLATFORM_ADMIN`, `organization` is `null`.)*
- **Errors:** `401` unauthorized, `403` inactive organization.

---

### `PATCH /api/auth/password`
Change the password for the currently logged-in user.

- **Auth:** `Authorization: Bearer <accessToken>`
- **Request Body:**
  ```json
  {
    "currentPassword": "Password@123",
    "newPassword": "NewPassword@123"
  }
  ```
  *(`newPassword` must be 6–128 characters.)*
- **Response `200 OK`:**
  ```json
  { "message": "Password updated" }
  ```
- **Errors:** `400` validation error or incorrect current password, `401` unauthorized.

---

### `POST /api/auth/logout`
Clears the server-side auth cookie (if used). Mobile clients should also clear SecureStore and AsyncStorage.

- **Auth:** None
- **Response `200 OK`:**
  ```json
  { "message": "Logged out" }
  ```

---

## 5. Protected Resource APIs (Quick Reference)

All endpoints below require `Authorization: Bearer <accessToken>`.

### Organizations (`/api/organizations`)
- `GET /api/organizations` — `PLATFORM_ADMIN` — List all organizations.
- `POST /api/organizations` — `PLATFORM_ADMIN` — Create organization (`{ name, email?, status? }`).
- `GET /api/organizations/me` — `ORG_ADMIN`, `MANAGER`, `MEMBER` — Current user's org + dashboard summary (`totalUsers`, `totalTeams`, `totalTasks`, `activeTasks`).
- `GET /api/organizations/:id` — `PLATFORM_ADMIN`, `ORG_ADMIN` (own org only).
- `PATCH /api/organizations/:id` — `PLATFORM_ADMIN`, `ORG_ADMIN` (own org only) — Update `{ name?, email?, status? }`.

### Users (`/api/users`)
- `GET /api/users` — `PLATFORM_ADMIN` (must pass `?organizationId=<id>`), `ORG_ADMIN`, `MANAGER` — Optional `?role=ORG_ADMIN|MANAGER|MEMBER`.
- `POST /api/users` — `PLATFORM_ADMIN` (pass `organizationId`, can assign `ORG_ADMIN|MANAGER|MEMBER`) or `ORG_ADMIN` (own org, can assign `MANAGER|MEMBER`) — Body: `{ name, email, password, role?, organizationId? }`.
- `PATCH /api/users/:id` — `ORG_ADMIN` — Update `{ name?, role?: "MANAGER"|"MEMBER", status?: "ACTIVE"|"INACTIVE" }`.

### Teams (`/api/teams`)
- `GET /api/teams` — `ORG_ADMIN` (all org teams), `MANAGER` (managed teams), `MEMBER` (joined teams).
- `POST /api/teams` — `ORG_ADMIN` — Create team (`{ name, description?, managerId? }`).
- `PATCH /api/teams/:id` — `ORG_ADMIN` — Update team / assign manager (`{ name?, description?, managerId? }`).
- `DELETE /api/teams/:id` — `ORG_ADMIN` — Delete team.
- `GET /api/teams/:id/members` — `ORG_ADMIN`, `MANAGER`, `MEMBER` — List team members.
- `POST /api/teams/:id/members` — `ORG_ADMIN` — Add member (`{ userId }`).
- `DELETE /api/teams/:id/members/:userId` — `ORG_ADMIN` — Remove member.

### Tasks (`/api/tasks`)
- `GET /api/tasks` — `ORG_ADMIN` (all org tasks), `MANAGER` (managed teams' tasks), `MEMBER` (assigned tasks). Optional filters: `?status=todo|progress|completed&teamId=<id>`.
- `GET /api/tasks/:id` — `ORG_ADMIN`, `MANAGER`, `MEMBER` (own assigned tasks only).
- `POST /api/tasks` — `MANAGER` — Create task in a managed team (`{ teamId, title, description?, assignedTo?, dueDate? }`).
- `PATCH /api/tasks/:id` — `MANAGER` (full update) or `MEMBER` (`{ status }` only on assigned tasks).

---

## 6. TypeScript Types & React Native Client Example

```ts
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type UserRole = 'PLATFORM_ADMIN' | 'ORG_ADMIN' | 'MANAGER' | 'MEMBER';
export type Status = 'ACTIVE' | 'INACTIVE';
export type TaskStatus = 'todo' | 'progress' | 'completed';

export interface User {
    id: number;
    organizationId: number | null;
    name: string;
    email: string;
    role: UserRole;
    status: Status;
    createdAt: string;
    updatedAt: string;
}

export interface Organization {
    id: number;
    name: string;
    email: string | null;
    status: Status;
    createdAt: string;
    updatedAt: string;
}

export interface AuthResponse {
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    refreshExpiresIn: number;
    user: User;
    organization: Organization | null;
}

const API_URL = 'http://<YOUR_LOCAL_IP>:3001';

export async function saveSession(data: AuthResponse): Promise<void> {
    await Promise.all([
        SecureStore.setItemAsync('accessToken', data.accessToken),
        SecureStore.setItemAsync('refreshToken', data.refreshToken),
        AsyncStorage.setItem('user', JSON.stringify(data.user)),
        AsyncStorage.setItem('organization', JSON.stringify(data.organization)),
    ]);
}

export async function clearSession(): Promise<void> {
    await Promise.all([
        SecureStore.deleteItemAsync('accessToken'),
        SecureStore.deleteItemAsync('refreshToken'),
        AsyncStorage.multiRemove(['user', 'organization']),
    ]);
}

export async function login(email: string, password: string): Promise<AuthResponse> {
    const res = await fetch(`${API_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) {
        throw new Error(typeof data.error === 'string' ? data.error : 'Login failed');
    }
    await saveSession(data);
    return data;
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
    let token = await SecureStore.getItemAsync('accessToken');

    const doRequest = (accessToken: string | null) =>
        fetch(`${API_URL}${path}`, {
            ...init,
            headers: {
                'Content-Type': 'application/json',
                ...(init.headers ?? {}),
                ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
            },
        });

    let res = await doRequest(token);

    if (res.status === 401) {
        const refreshToken = await SecureStore.getItemAsync('refreshToken');
        if (!refreshToken) {
            return res;
        }

        const refreshRes = await fetch(`${API_URL}/api/auth/refresh`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken }),
        });

        if (!refreshRes.ok) {
            await clearSession();
            return res;
        }

        const refreshed = (await refreshRes.json()) as AuthResponse;
        await saveSession(refreshed);
        token = refreshed.accessToken;
        res = await doRequest(token);
    }

    return res;
}
```

---

## 7. Seeded Dev Accounts (for Local Testing)

Run `npm run seed` on the backend to populate these accounts:

| Role | Email | Password | Organization |
| --- | --- | --- | --- |
| `PLATFORM_ADMIN` | `admin@platform.local` | `Admin@123456` | `null` |
| `ORG_ADMIN` | `sarah.jenkins@meridianbuild.com` | `Password@123` | Meridian Build Group (`ACTIVE`) |
| `MANAGER` | `marcus.cole@meridianbuild.com` | `Password@123` | Meridian Build Group (`ACTIVE`) |
| `MEMBER` | `elena.vance@meridianbuild.com` | `Password@123` | Meridian Build Group (`ACTIVE`) |
| `ORG_ADMIN` | `aarav.sharma@novacloud.io` | `Password@123` | Nova Cloud Systems (`ACTIVE`) |
| `ORG_ADMIN` | `owen.grant@legacyworks.example` | `Password@123` | Legacy Works Co (`INACTIVE` — login returns `403`) |
