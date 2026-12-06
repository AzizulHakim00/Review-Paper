# Run the Research Desk on your Windows PC

## Start Docker and import the papers

1. Open Docker Desktop and wait for its Linux container engine. Open PowerShell in the repository's workspace-site folder.
2. Create imports/papers if needed. Copy your original paper ZIP archives and any standalone proposal or example PDFs into it. Keep the ZIPs intact.
3. Run the setup script. It creates unique login passwords, builds the Linux image, starts the desk, and imports the ZIP contents.

~~~powershell
New-Item -ItemType Directory -Path .\imports\papers -Force | Out-Null
powershell -NoProfile -ExecutionPolicy Bypass -File .\Start-ResearchDesk.ps1
~~~

Open http://localhost:4173. The browser will prompt for a username and password. Use **owner** with WORKSPACE_OWNER_PASSWORD from the local .env file. The usernames **reader** and **editor** use their own passwords in the same file. Share only the password for the role you want a teammate to use.

From **PDF library**, choose a paper and switch between **Page** and **Text**. The local reader renders the page on your PC and extracts the selectable text. It attempts English OCR on image-only pages. Tables, equations, and multilingual scans are best read in the rendered page. **Original PDF** opens the stored PDF on the same server.

## When you get more papers

Copy ZIPs and PDFs into imports/papers and run:

~~~powershell
docker compose exec -T desk python3 import-papers.py
~~~

The importer matches known files by SHA-256, even when the ZIP was renamed. To add a PDF to a candidate without an audited copy, name it with a visible catalog ID, such as FTD-012_MyPaper.pdf, or upload it from that candidate's record. Existing PDFs with different content are preserved. The ZIPs stay in the Windows folder. The PDFs used by the site are stored separately in the Docker volume. A fresh install has a catalog but no paper files until import runs. Hosted and local project data are separate.

## Share with your team

Your PC can host the desk while it is on, awake, online, and running Docker. The default link works on your own computer. For teammates, install and sign in to Tailscale on the host and teammate devices, invite them to your tailnet, and allow their devices to reach this PC. Enable MagicDNS and HTTPS for your tailnet, then run on the host:

~~~powershell
tailscale serve --bg 4173
tailscale serve status
~~~

If you changed DESK_PORT, use that port. Send the HTTPS address printed by Tailscale and the **reader** credentials privately. Use **editor** only for contributors who should change shared notes and the manuscript. The default Docker port stays bound to loopback and Serve forwards tailnet HTTPS to it. The same URL stops responding when your PC sleeps, loses network access, or stops Docker. [Tailscale team sharing](https://tailscale.com/docs/use-cases/application-testing/share-local-dev-server-with-team)

## Dataset files

Make a versioned folder in datasets, for example datasets/experiment-v1. Add a README with the source, release version, license and contents, and add the ZIP, CSV, or other files that your team can access. **Datasets** lists the files and offers authenticated downloads. Refresh the page after adding files. Leave restricted or unapproved datasets outside this mounted folder. A dataset ZIP stays a ZIP and the desk does not train models or unpack it.

## Persistence and backups

- **desk-data Docker volume** holds PDFs, SQLite records, manuscript edits, notes, and figures. Rebuilding the image or running docker compose down preserves the named volume. Removing the volume deletes those local records.
- **imports and datasets** are Windows folders. Back up those folders and keep the .env passwords in a secure place.
- To make a consistent snapshot of the paper library and database, stop the desk first and copy the volume via a one-off container:

The archive is written directly to a Windows folder so it also works with PowerShell 5.1.

~~~powershell
docker compose stop desk
New-Item -ItemType Directory -Path .\backups -Force | Out-Null
$backup = (Resolve-Path .\backups).Path
docker compose run --rm --no-deps --volume "${backup}:/backup" desk tar -czf /backup/research-desk-data.tar.gz -C /data .
docker compose start desk
~~~

The optional Groq assistant needs a local key configured under **Team & settings**, or as GROQ_API_KEY in the local .env file. Reading PDFs, datasets and the manuscript works independently of Groq.
