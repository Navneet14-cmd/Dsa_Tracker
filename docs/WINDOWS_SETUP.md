# Running the backend on an always-on Windows laptop

This guide turns a Windows 10/11 laptop into a small home server that runs
**Postgres** and the **DSA Tracker API**. It needs no AI. The Expo app on your phone
then talks to the laptop over your Wi-Fi, or from anywhere through Tailscale.

```
 phone (Expo app) ──Wi-Fi / Tailscale──▶ laptop :3000  DSA Tracker API (pm2)        task "DSA Tracker API"
                                                 └──▶ localhost:5432   Postgres     Windows service
```

Only port 3000 is reachable from other devices. Postgres only listens on localhost,
and the API runs on the same machine, so it never needs to be exposed.

**Short version:** do steps 1–3. Then run `start.ps1`,
`install-startup-task.ps1` (Admin) and `check.ps1`. Do steps 5–10 once.

Run every command in **PowerShell**. Commands marked **(Admin)** need an
elevated window: right-click Start, then choose *Terminal (Admin)*.

---

## 1. Install the tools

Use `winget`, which ships with Windows 11 and current Windows 10:

```powershell
winget install --id Git.Git -e
winget install --id OpenJS.NodeJS.LTS -e
winget install --id tailscale.tailscale -e     # optional, for access away from home
```

Then **close and reopen PowerShell** so the new commands are on your PATH, and
check them:

```powershell
git --version; node -v; npm -v
npm install -g pm2
```

Allow local scripts to run. This applies to your user only, and the repo's
scripts aren't downloaded files, so `RemoteSigned` is enough:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

## 2. Postgres

Use the **native installer**. It runs as a Windows service, so it starts at boot
before anyone logs in. Docker Desktop is the alternative, but it only starts
after you log in, which works against an unattended server.

### Option A: native Postgres (recommended)

```powershell
winget install --id PostgreSQL.PostgreSQL.16 -e --interactive
```

The installer asks for a password for the `postgres` superuser. Keep the default
port **5432**. You can skip Stack Builder at the end.

Next, create an app user and database. Pick your own password and use it in both
commands below:

```powershell
$psql = "C:\Program Files\PostgreSQL\16\bin\psql.exe"
& $psql -U postgres -h localhost -c "CREATE USER dsa WITH PASSWORD 'choose-a-strong-password';"
& $psql -U postgres -h localhost -c "CREATE DATABASE dsatracker OWNER dsa;"
```

Each `psql` command asks for the `postgres` password from the installer. Postgres
only listens on localhost by default, which is what you want: only the API talks
to it.

The service is already set to start automatically. To check:

```powershell
Get-Service postgresql*
```

### Option B: Docker Desktop

```powershell
winget install --id Docker.DockerDesktop -e
# reboot, start Docker Desktop once, enable "Start Docker Desktop when you sign in"
cd $HOME\Dsa-Tracker        # after cloning (step 3)
docker compose up -d db
```

This uses `docker-compose.yml`: user `dsa`, password `dsa`, port 5432, and it
creates both `dsatracker` and `dsatracker_test`. Docker only starts after you
log in, so also turn on Windows auto-login, or log in once after every reboot.

## 3. Get the code and configure it

```powershell
cd $HOME
git clone https://github.com/<you>/Dsa-Tracker.git
cd Dsa-Tracker
.\scripts\windows\setup.ps1 -DatabaseUrl "postgresql://dsa:choose-a-strong-password@localhost:5432/dsatracker?schema=public"
```

With Docker (option B), use
`-DatabaseUrl "postgresql://dsa:dsa@localhost:5432/dsatracker?schema=public"`.

`setup.ps1` does the following:

1. Creates `.env` from `.env.example` with a random `JWT_SECRET` and `NODE_ENV=production`.
   If `.env` already exists, it's kept.
2. Writes `DATABASE_URL` when you pass `-DatabaseUrl`.
3. Runs `npm ci`, `prisma generate`, `prisma migrate deploy` and `prisma db seed`
   (topics, patterns and the NeetCode 150; safe to repeat), then builds.

It's safe to re-run at any time.

Settings in `.env` you might change (each one is explained in `.env.example`):

| Variable | Default | Notes |
|---|---|---|
| `PORT` / `HOST` | `3000` / `0.0.0.0` | `0.0.0.0` makes it reachable from the LAN |

## 4. Start it

```powershell
.\scripts\windows\start.ps1
```

This builds the app, starts it under pm2 as `dsa-tracker-api`, runs `pm2 save`
and checks `/health`. The startup log lists the addresses your phone can use:

```powershell
pm2 logs dsa-tracker-api --lines 20 --nostream
#  Network: http://192.168.1.50:3000  (Wi-Fi)
#  Network: http://100.101.102.103:3000  (Tailscale)
```

Useful pm2 commands: `pm2 status`, `pm2 logs dsa-tracker-api`,
`pm2 restart dsa-tracker-api`, `pm2 stop dsa-tracker-api`. Logs are written to
`.\logs\`.

Until you do step 7, the API runs inside your login session, so **signing out
stops it**. Locking the screen (Win+L) is fine. After step 7, `start.ps1` and
`update.ps1` hand pm2 over to the startup task, and the API keeps running after
you sign out.

## 5. Give the laptop a fixed LAN IP

Your phone needs an address that doesn't change.

**Best option: a DHCP reservation on your router.** Look up the laptop's MAC
address, then reserve an IP for it in the router's admin page (often
http://192.168.1.1, under "DHCP reservation", "Address reservation" or
"Static lease"):

```powershell
Get-NetAdapter | Where-Object Status -eq Up | Select-Object Name, MacAddress
```

**Alternative: set a static IP on the laptop (Admin).** Read your current
values first, then pick a free address outside the router's DHCP range:

```powershell
Get-NetIPConfiguration | Where-Object IPv4DefaultGateway
# Example values: interface "Wi-Fi", IP 192.168.1.50/24, gateway 192.168.1.1
New-NetIPAddress -InterfaceAlias "Wi-Fi" -IPAddress 192.168.1.50 -PrefixLength 24 -DefaultGateway 192.168.1.1
Set-DnsClientServerAddress -InterfaceAlias "Wi-Fi" -ServerAddresses 192.168.1.1, 1.1.1.1
```

To undo it:
`Set-NetIPInterface -InterfaceAlias "Wi-Fi" -Dhcp Enabled; Set-DnsClientServerAddress -InterfaceAlias "Wi-Fi" -ResetServerAddresses`.

## 6. Open the firewall for the API (Admin)

Mark your home network as **Private**, then allow port 3000 on private networks
and from Tailscale only:

```powershell
Get-NetConnectionProfile
Set-NetConnectionProfile -InterfaceAlias "Wi-Fi" -NetworkCategory Private

New-NetFirewallRule -DisplayName "DSA Tracker API (LAN)" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private
New-NetFirewallRule -DisplayName "DSA Tracker API (Tailscale)" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -RemoteAddress 100.64.0.0/10
```

Don't open port 5432 (Postgres). The API talks to it over localhost, so only port
3000 needs to be reachable.

To check from the phone, open `http://<laptop-ip>:3000/health` in its browser.

## 7. Start everything at boot (Admin)

This uses **Task Scheduler** rather than `pm2-windows-startup` or
`pm2-installer`, which have been unreliable on recent Windows and Node
versions. Startup tasks run before anyone logs in, survive Node upgrades and
are easy to inspect.

```powershell
cd $HOME\Dsa-Tracker
.\scripts\windows\install-startup-task.ps1
```

This registers two tasks that run as your user, without storing your
password, so the API uses your `~\.pm2` process list:

| Task | When | What |
|---|---|---|
| **DSA Tracker API** | boot + 45 s | `scripts\windows\boot.ps1`: waits for Postgres, then `pm2 resurrect` |
| **DSA Tracker Backup** | daily, 03:00 | `scripts\windows\backup.ps1`: see [Backups](#backups-and-restoring) |

The API task restarts up to 5 times if it fails. The script also removes the "DSA Tracker"
and "DSA Tracker Ollama" tasks from older versions of this guide. Ollama is no
longer used, so you can uninstall it: `winget uninstall Ollama.Ollama`.

Test it without rebooting, then reboot and test again:

```powershell
pm2 kill
Start-ScheduledTask -TaskName "DSA Tracker API"
Start-Sleep 30
.\scripts\windows\check.ps1
```

The log is `logs\boot.log`. To see the tasks:
`Get-ScheduledTask -TaskName "DSA Tracker*" | Get-ScheduledTaskInfo`. To remove them:
`Unregister-ScheduledTask -TaskName "DSA Tracker*" -Confirm:$false`.

## 8. Keep the laptop awake when plugged in (Admin)

```powershell
powercfg /change standby-timeout-ac 0         # never sleep on AC power
powercfg /change hibernate-timeout-ac 0       # never hibernate on AC power
powercfg /change monitor-timeout-ac 5         # screen can still turn off
# Closing the lid on AC power does nothing (0 = do nothing):
powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
powercfg /setactive SCHEME_CURRENT
```

Also worth doing:

- Settings > Windows Update > Advanced options > **Active hours**: set them so
  update restarts happen when you're not studying. The boot task brings
  everything back after a restart.
- Settings > Network & internet > Wi-Fi > *your network* > Properties: keep it
  set to **Private**.
- In Device Manager, on the Wi-Fi adapter's Power Management tab, untick
  "Allow the computer to turn off this device to save power".

## 9. Tailscale (reach it away from home)

1. Install Tailscale on the laptop (step 1) and sign in: `tailscale up`, or use
   the tray icon. Tailscale runs as a Windows service, so it works at boot.
2. Install Tailscale on your phone and sign in with the same account.
3. Find the laptop's Tailscale IP:

   ```powershell
   tailscale ip -4      # e.g. 100.101.102.103
   ```

   MagicDNS also gives it a name, such as `http://my-laptop:3000`. The firewall
   rule from step 6 already allows the 100.64.0.0/10 range.

## 10. Point the phone app at the laptop

Install the APK from the repo's **Releases** page. On the login screen, tap
**Server**, enter the laptop's address, tap **Test connection**, then **Save**:

- From anywhere, with Tailscale on the phone: `http://100.101.102.103:3000`
- At home only: `http://192.168.1.50:3000`

The Tailscale address works both at home and away, so it's the simplest single
choice if you keep Tailscale on. You can change it later in Settings without
reinstalling the app.

The API uses plain HTTP, and the app allows that. Traffic over Tailscale is
encrypted anyway; on home Wi-Fi it is not.

When developing with Expo, `EXPO_PUBLIC_API_URL` in `mobile/.env` sets the default
address.

---

## Updating after you push new code

```powershell
cd $HOME\Dsa-Tracker
.\scripts\windows\update.ps1
.\scripts\windows\check.ps1
```

This backs up the database first, then runs `git pull --ff-only`, `npm ci`, `prisma generate`,
`prisma migrate deploy` and `prisma db seed`, then rebuilds. It restarts the
API with `pm2 startOrReload` and `pm2 save`, hands pm2 to the startup task, and
runs a health check. It refuses to run if
tracked files have local edits. `.env` is untracked, so it's never touched.

## Backups and restoring

The **DSA Tracker Backup** task (step 7) saves the whole database every day at
03:00. If the laptop was off, it runs when it's next on. The newest 14 backups are
kept in `%USERPROFILE%\DSA-Tracker-Backups`, and every run is noted in
`logs\backup.log`. `update.ps1` also makes a backup before it changes anything.

A backup on the same disk doesn't help if the disk dies. Point it at a synced or
external folder in `.env`:

```powershell
BACKUP_DIR="C:\Users\you\OneDrive\DSA-Tracker-Backups"
```

Back up now: `.\scripts\windows\backup.ps1`

**Restore.** This goes into a new database first, so nothing is lost if something
goes wrong. Use your own version number, password and file name:

```powershell
cd $HOME\Dsa-Tracker
pm2 stop dsa-tracker-api
$bin = "C:\Program Files\PostgreSQL\16\bin"
$file = "$HOME\DSA-Tracker-Backups\dsatracker-20270102-030000.dump"

# 1. Restore into a new, empty database
& "$bin\psql.exe" -U postgres -h localhost -c "CREATE DATABASE dsatracker_restored OWNER dsa;"
& "$bin\pg_restore.exe" -U dsa -h localhost -d dsatracker_restored --no-owner --exit-on-error $file

# 2. Check it: this should print the number of problems you had
& "$bin\psql.exe" -U dsa -h localhost -d dsatracker_restored -c 'SELECT count(*) FROM \"Problem\";'

# 3. Swap the names. The old database is kept as dsatracker_old
& "$bin\psql.exe" -U postgres -h localhost -c "ALTER DATABASE dsatracker RENAME TO dsatracker_old;"
& "$bin\psql.exe" -U postgres -h localhost -c "ALTER DATABASE dsatracker_restored RENAME TO dsatracker;"

# 4. Bring the schema up to date and start again
npx prisma migrate deploy
pm2 restart dsa-tracker-api
.\scripts\windows\check.ps1
```

On a **new laptop**, do steps 1 to 3 of this guide, then the restore above.

With Docker (option B), install the Postgres tools on Windows as well, so
`pg_dump` is available; the script connects to the container over localhost.

## Troubleshooting

**Start here:**

```powershell
cd $HOME\Dsa-Tracker
.\scripts\windows\check.ps1
```

It prints PASS or FAIL for each of these, in order: Node, Postgres connection,
migrations, the pm2 process, `/health` and the latest backup.
Each FAIL line says what to run.

**pm2 and the API:**

```powershell
pm2 status                                     # dsa-tracker-api should be "online"
pm2 logs dsa-tracker-api --lines 50 --nostream # recent output, including errors
pm2 restart dsa-tracker-api --update-env       # after editing .env
Get-Content .\logs\boot.log -Tail 30           # what the boot task did
```

**Which server is the phone using?** Open Settings in the app. "Test connection"
says whether it answers.

- **Pointed at the laptop:** backend changes you make on the Mac don't reach the
  phone until you commit, push, and run `.\scripts\windows\update.ps1` on the
  laptop.
- **To test Mac changes right away:** run `npm run dev` on the Mac and change the
  server address in the app to `http://<mac-ip>:3000`. Switch back afterwards.
  The two backends have separate databases, so problems you log against one
  don't show up in the other.

**Script errors:** run `powershell.exe -File .\scripts\windows\lint.ps1`. It
parse-checks every script with Windows PowerShell's own parser, and runs
PSScriptAnalyzer if it's installed.


| Symptom | Check |
|---|---|
| Phone can't connect | `/health` from the phone's browser; `Get-NetConnectionProfile` (must be Private); firewall rule; same Wi-Fi; correct address in the app (Settings > Server > Test connection) |
| `EADDRINUSE` in logs | Something else is on port 3000: `Get-NetTCPConnection -LocalPort 3000` |
| API stops when you sign out | Run `install-startup-task.ps1` (step 7), then `start.ps1` again |
| `P1001: Can't reach database` | `Get-Service postgresql*`; check DATABASE_URL in `.env` |
| `npm ci` fails with EPERM | The API is holding files open: `pm2 stop dsa-tracker-api`, then retry (update.ps1 does this) |
| Nothing after reboot | `Get-Content .\logs\boot.log -Tail 50`; `Get-ScheduledTask -TaskName "DSA Tracker*" \| Get-ScheduledTaskInfo` (LastTaskResult 0 = ok) |
