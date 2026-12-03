# Deploy ke Azure

Semua file & workflow sudah disiapkan. Saat deploy tinggal membuat resource di Azure, lalu memasang
secret di GitHub. Selama secret belum dipasang, workflow Azure tidak gagal: hanya muncul catatan
"belum di-deploy" di tab Actions.

Ada dua bagian yang terpisah:

| Bagian | Apa | Layanan Azure | Biaya |
|---|---|---|---|
| A | Dashboard (website) | Static Web Apps, plan **Free** | Gratis |
| B | Notifier (server notifikasi) | App Service (Web App), plan **Basic B1** | Berbayar per jam selama resource ada |

Siapa mengerjakan apa:

- **Pemilik akun Azure**: membuat resource, mengambil token/publish profile, mengirimnya lewat jalur pribadi.
- **Pemilik repo GitHub**: memasang secret di GitHub dan menjalankan workflow.

Bagian B boleh dilewati: tanpa Azure, notifier tetap bisa jalan di laptop
(lihat [notifier/README.md](../notifier/README.md)).

---

## A. Dashboard ke Azure Static Web Apps

### Di Azure Portal (pemilik akun Azure)

1. **Create a resource** > cari **Static Web App** > **Create**.
2. Isi:
   - Resource group: buat baru, misalnya `fridgeguard-rg`
   - Name: misalnya `fridgeguard-dashboard`
   - Plan type: **Free**
   - Region: **East Asia** atau **Southeast Asia**
   - Deployment source: **Other** (bukan GitHub, supaya Azure tidak membuat workflow dobel)
3. **Review + create** > **Create**, tunggu selesai, **Go to resource**.
4. Di halaman Overview klik **Manage deployment token**, salin token-nya, kirim ke pemilik repo lewat jalur pribadi.
5. Catat URL di Overview (formatnya `https://<nama-acak>.azurestaticapps.net`).

### Di GitHub (pemilik repo)

1. Repo > **Settings > Secrets and variables > Actions > New repository secret**.
2. Name: `AZURE_STATIC_WEB_APPS_API_TOKEN`, Secret: token dari Azure > **Add secret**.
3. Tab **Actions** > **Deploy dashboard ke Azure Static Web Apps** > **Run workflow**.
4. Kalau hijau, buka URL dari langkah A5. Dashboard harus tampil dan "Terhubung ke broker".

---

## B. Notifier ke Azure App Service

### 1. Buat Web App (pemilik akun Azure)

1. **Create a resource** > **Web App** > **Create**.
2. Tab **Basics**:
   - Resource group: sama dengan bagian A (`fridgeguard-rg`)
   - Name: **`fridgeguard-notifier-kel7`** (kalau sudah dipakai orang, pakai nama lain dan catat)
   - Publish: **Code**
   - Runtime stack: **Node 22 LTS** (atau versi LTS yang lebih baru)
   - Operating System: **Linux**
   - Region: **Southeast Asia**
   - Pricing plan: **Basic B1**. **Jangan Free F1**: di Free, app dimatikan otomatis setelah sekitar
     20 menit tanpa pengunjung, jadi notifier ikut mati. Fitur "Always On" baru ada mulai Basic.
3. **Review + create** > **Create**, tunggu selesai, **Go to resource**.

### 2. Atur Web App (pemilik akun Azure)

1. **Settings > Configuration > General settings**:
   - **SCM Basic Auth Publishing Credentials**: **On** (wajib, supaya publish profile bisa diunduh)
   - **Always on**: **On**
   - **Save**.
2. **Settings > Environment variables** > tab **App settings** > tambahkan (lalu **Apply**):

   | Name | Value |
   |---|---|
   | `VAPID_PUBLIC_KEY` | isi `publicKey` dari file `notifier/data/vapid.json` di laptop yang sudah menjalankan notifier |
   | `VAPID_PRIVATE_KEY` | isi `privateKey` dari file yang sama (**rahasia**) |
   | `DATA_DIR` | `/home/data` |

   Kunci harus sama dengan notifier di laptop, supaya HP/laptop yang sudah berlangganan tetap menerima
   notifikasi tanpa perlu mengaktifkan ulang. File `vapid.json` minta ke pemilik repo lewat jalur pribadi.
3. (Opsional) **Monitoring > Health check**: Enable, path `/health`.
4. Kembali ke **Overview** > **Download publish profile**. Kirim file `.PublishSettings` ke pemilik repo
   lewat jalur pribadi (isinya rahasia).
   Kalau tombolnya tidak bisa diklik: pastikan langkah 2.1 sudah disimpan, lalu **Restart** app dan coba lagi.

### 3. Pasang di GitHub (pemilik repo)

1. Repo > **Settings > Secrets and variables > Actions**.
2. Tab **Secrets** > **New repository secret**:
   Name `AZURE_NOTIFIER_PUBLISH_PROFILE`, Secret: **seluruh isi** file `.PublishSettings` (buka dengan Notepad, salin semua).
3. Kalau nama Web App **bukan** `fridgeguard-notifier-kel7`: tab **Variables** > **New repository variable**,
   Name `AZURE_NOTIFIER_APP_NAME`, Value: nama Web App-nya.
4. Tab **Actions** > **Deploy notifier ke Azure App Service** > **Run workflow**.
5. Kalau hijau, langkah terakhir workflow menampilkan isi `/health`. Cek di browser juga:
   `https://<nama-app>.azurewebsites.net/health` (URL persisnya ada di Overview Web App), harus ada
   `"peran": "aktif (mengirim push)"` dan `"broker": "terhubung"`.

### 4. Setelah notifier di Azure jalan

- Notifier di laptop **boleh tetap jalan**: otomatis jadi cadangan (log-nya menulis `Notifier ini CADANGAN`),
  tidak mengirim apa-apa, dan mengambil alih kalau Azure mati. Kalau mau dimatikan:
  `notifier/windows/hapus-otomatis.bat`.
- Di dashboard, menu **Perangkat > Notifikasi push** menampilkan **Server notifier: Online (Azure) + 1 cadangan**.
- Log Azure: Web App > **Monitoring > Log stream**.

---

## Checklist hari deploy

- [ ] A: Static Web App dibuat (Free), token dipasang sebagai `AZURE_STATIC_WEB_APPS_API_TOKEN`
- [ ] A: Workflow dashboard hijau, URL Azure bisa dibuka dan "Terhubung ke broker"
- [ ] B: Web App dibuat (Linux, Node 22 LTS, **Basic B1**)
- [ ] B: SCM Basic Auth **On**, Always On **On**
- [ ] B: App settings `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `DATA_DIR` terisi
- [ ] B: Publish profile dipasang sebagai `AZURE_NOTIFIER_PUBLISH_PROFILE` (+ variable nama app kalau beda)
- [ ] B: Workflow notifier hijau, `/health` menunjukkan `aktif` dan `terhubung`
- [ ] Tes: di dashboard (link Azure), Perangkat > Notifikasi push > **Tes push dari server** masuk di HP & laptop
- [ ] Tes: buka pintu kulkas > 5 detik dengan tab dashboard ditutup, notifikasi masuk

## Catatan

- **Pakai satu link dashboard saja** untuk berlangganan (Azure *atau* GitHub Pages). Langganan dicatat per
  website: kalau satu HP mengaktifkan alert di dua link, notifikasinya masuk dua kali. Kalau pindah ke link
  Azure, matikan alert di link GitHub Pages dulu (tekan tombolnya sampai jadi "Aktifkan alert").
- **Biaya**: App Service B1 dihitung per jam selama App Service Plan-nya ada, walaupun app di-Stop.
  Setelah penilaian selesai, hapus resource group `fridgeguard-rg` supaya kredit tidak terus terpakai.
- Workflow GitHub Pages tetap jalan seperti biasa; dashboard di GitHub Pages tetap bisa dipakai sebagai cadangan.
