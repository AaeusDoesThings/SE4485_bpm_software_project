# Business Process Mining Software

This application consists of:

- FastAPI backend for process mining
- Next.js frontend
- MySQL database for persistent BPM event-log imports

## Run with Docker

### Prerequisites

Install Docker and Docker Compose. Verify the installation with:

```bash
docker --version
docker compose version
```

### Clone the repository

```bash
git clone https://github.com/AaeusDoesThings/SE4485_bpm_software_project.git bpm_software_project
cd bpm_software_project
```

### Configure Cattr database access

The in-app **Generate CSV** workflow reads Cattr's database directly. Start the
Cattr Compose stack first so it creates the shared Docker network. Create
`cattr/.env` as described in the [Cattr README](cattr/README.md) before starting
it:

```bash
cd cattr
docker compose up -d
```

For least-privilege access, create a read-only database account. From the
`cattr` directory, connect as the database root user (enter `DB_ROOT_PASSWORD`
from `cattr/.env` when prompted):

```bash
docker compose exec db mysql -uroot -p
```

Then run these SQL statements, choosing a unique password:

```sql
CREATE USER IF NOT EXISTS 'bpm_reader'@'%' IDENTIFIED BY 'replace-with-a-secure-password';
GRANT SELECT ON cattr.* TO 'bpm_reader'@'%';
```

Return to the repository root and set the same account and password in its
`.env` file:

```bash
cd ..
```

```env
CATTR_DB_USER=bpm_reader
CATTR_DB_PASSWORD=replace-with-a-secure-password
```

Do not commit either `.env` file or real passwords. The backend connects to the
Cattr database over the private `bpm-cattr` Docker network; the database port
is not published to the host.

### Build and start the application

From the repository root, the Compose file builds the backend and frontend and
starts the BPM database:

```bash
docker compose up --build
```

Open the application at:

- Frontend: http://localhost:3000
- Backend API: http://localhost:8000
- Swagger UI: http://localhost:8000/docs
- ReDoc: http://localhost:8000/redoc

Each CSV upload is saved as a separate event-log import in the BPM MySQL
database. Use **Upload event log** to import a new CSV or select a previously
saved import and load its events and BPMN diagram. The database uses a Docker
volume, so imported logs persist across container restarts.

### Generate an event log from Cattr

In the app, open **Generate CSV**, select one or more Cattr projects, map each
Cattr user to their business role, and enter the timezone used by Cattr. The
page previews up to 50 individual time intervals. **Generate CSV & analyze**
creates the CSV in backend memory, imports its events into the app's BPM
database, and opens the saved event log and BPMN diagram. The app does not save
an intermediate CSV file under `server/exports`. Cattr is the source database;
the separate BPM database stores the imported event log for later viewing.

The Cattr database account is configured on the backend, not entered into the
page. Configure `CATTR_DB_USER` and `CATTR_DB_PASSWORD` as described above.
Imports are limited to 100,000 events at a time. The standalone
`event-log-exporter` Compose profile remains available for users who explicitly
want a numbered CSV snapshot under `server/exports`.

For local development, the BPM database is available to MySQL Workbench at
`127.0.0.1:3307`, database `bpm`, user `bpm_app`, password
`bpm_local_only`. Override `BPM_DB_PASSWORD` and `BPM_DB_ROOT_PASSWORD` in a
root `.env` file before using this beyond local development; these fallback
credentials are for local testing only. Avoid `docker compose down -v` unless
you intend to delete the saved event-log history.

To run the application in the background:

```bash
docker compose up --build -d
```

### Pull base images manually (optional)

Docker pulls these base images automatically during the build if they are not already available locally. To pull them manually:

```bash
docker pull python:3.11-slim
docker pull node:20
```

### View logs

```bash
docker compose logs -f
```

To view logs for one service:

```bash
docker compose logs -f backend
docker compose logs -f frontend
```

### Stop the application
```bash
docker compose down
```

To also remove orphaned containers:
```bash
docker compose down --remove-orphans
```

### Rebuild after code changes
```bash
docker compose up --build
```

## Run locally without Docker

### Backend
```bash
cd server
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
fastapi dev
```

The backend runs at http://localhost:8000.

### Generate a synthetic onboarding event log

The generator assigns each activity to a role from the predefined catalog in
`server/generate_onboarding_csv.py`. Activities are grouped by responsibility:
HR Manager coordinates onboarding and follow-ups, New Hire completes documents
and training, and IT Staff handles devices, accounts, and technical access.
No AI service is needed.

```bash
python server/generate_onboarding_csv.py --cases 10 --output server/examples/synthetic_onboarding.csv
```

The generated CSV can be uploaded through the app. It contains synthetic data,
not actual employee records. Use `--start-date YYYY-MM-DD` to choose the first
case date, and `--seed NUMBER` to make output repeatable.

### Frontend
In a separate terminal:

```bash
cd client
npm install
npm run dev
```

The frontend runs at http://localhost:3000.


## Update an Existing Clone
If you already cloned an older version, you do not need to clone it again.

### Open the existing project folder

```bash
cd path/to/your/existing-project
```

### Check for local changes

```bash
git status
```

If you have uncommitted changes, save them before updating:

```bash
git add .
git commit -m "Save local changes before update"
```

### Update the repository URL

If the existing clone already has an `origin` remote, update it with:

```bash
git remote set-url origin https://github.com/AaeusDoesThings/SE4485_bpm_software_project.git
```

If it does not have an `origin` remote, add one instead:

```bash
git remote add origin https://github.com/AaeusDoesThings/SE4485_bpm_software_project.git
```

Verify the remote:

```bash
git remote -v
```

### Download the latest version

```bash
git fetch origin
git pull --rebase origin main
```

If Git reports conflicts, resolve them in the listed files, then run:

```bash
git add .
git commit -m "Resolve update conflicts"
```

### Rebuild and start the application

Run this from the project root, where `docker-compose.yml` is located:

```bash
docker compose up --build
```
