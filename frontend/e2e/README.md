# Integrated frontend review tests

Run only against a **disposable, isolated, synthetic** HMS Compose project. These tests create qa.* staff accounts if missing, assign a department and weekly hours to the test Doctor if needed, and create a synthetic patient and appointment. The admission test registers one more synthetic patient and discharges it. The temporary shift is deleted. The appointment is cancelled and the temporary grant and schedule change are reversed in finally blocks. Accounts, records, audit events and cancelled bookings remain in the isolated test database. An interrupted run can leave fixture changes. Use a fresh database with the default permissions. Do not reuse an existing deployment or shared database.

The suite uses Node's test runner and Playwright. It authenticates via the real browser UI and HTTP API. Only the nullable system actor response is intercepted. All other tests use the integrated backend. No CI workflow is changed. The default npm test command still runs the unit and contract tests independently.

## PowerShell

From the repository root, choose unused loopback ports and a new Compose project name. The bootstrap user and the synthetic qa.* users must use the same temporary password for this isolated suite. Keep credentials out of source control.

~~~powershell
$project = 'hms_e2e_' + [guid]::NewGuid().ToString('N').Substring(0,10)
$env:HMS_HTTP_PORT='18495'
$env:HMS_BACKEND_PORT='18494'
$env:HMS_BOOTSTRAP_ADMIN_USERNAME='admin.demo'
$env:HMS_BOOTSTRAP_ADMIN_PASSWORD=[guid]::NewGuid().ToString('N')+'!Tr9'
docker compose -p $project up -d --build --wait frontend
$env:HMS_E2E_ISOLATED='yes'
$env:HMS_E2E_URL="http://127.0.0.1:$env:HMS_HTTP_PORT"
$env:HMS_E2E_PASSWORD=$env:HMS_BOOTSTRAP_ADMIN_PASSWORD
$env:HMS_E2E_EVIDENCE=Join-Path $env:TEMP $project
Set-Location frontend
npm.cmd ci
npx.cmd playwright install chromium
npm.cmd run test:e2e
~~~

For a locally installed Edge browser set HMS_E2E_CHANNEL to msedge instead of installing Chromium. HMS_E2E_EVIDENCE is optional. The suite checks all eight roles, focus-triggered directory permission updates, the authorization boundary, a synthetic booking and conflict, a weekly change and restoration, layout editing with undo, redo and room labels, admission and discharge through the plan, cleaning, a shift on the timeline, page overflow for every role, language and theme, language persistence within an open form and responsive navigation. Expected 403 responses from the directory permission probe are logged separately. Run the suite sequentially with no concurrent writes to the synthetic Doctor or role grants.
