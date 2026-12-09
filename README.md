# Web Portal

A modern web application built with Next.js, featuring authentication, database integration, and a beautiful UI.

## Features

- 🔐 Authentication using Clerk and NextAuth.js
- 🎨 Modern UI with Tailwind CSS and Radix UI components
- 📱 Responsive design
- 🔄 Real-time updates
- 📧 Email functionality with Nodemailer
- 🗄️ Database integration with MongoDB and Supabase

## Tech Stack

- **Frontend Framework**: Next.js 15
- **UI Components**: 
  - Tailwind CSS
  - Radix UI
  - Lucide React Icons
- **Authentication**: 
  - Clerk
  - NextAuth.js
- **Database**: 
  - MongoDB
  - Supabase
- **Styling**: 
  - Tailwind CSS
  - CSS Modules
- **Development Tools**:
  - TypeScript
  - ESLint
  - PostCSS
 
## Demo Video

[![Watch the video](https://img.youtube.com/vi/HZ9t7hmjr74/0.jpg)](https://youtu.be/HZ9t7hmjr74)

## Getting Started

### Prerequisites

- Node.js (Latest LTS version recommended)
- npm or yarn
- MongoDB database
- Supabase account
- Clerk account

### Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/huzaifa-jawad367/Biomass-Web-App.git
   cd Biomass-Web-App
   ```

2. Install dependencies:
   ```bash
   cd frontend
   npm install
   ```

3. Set up environment variables:
   Create a `.env.local` file in the frontend directory with the following variables:
   ```
   # Authentication
   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=your_clerk_publishable_key
   CLERK_SECRET_KEY=your_clerk_secret_key
   NEXTAUTH_SECRET=your_nextauth_secret
   NEXTAUTH_URL=http://localhost:3000

   # Database
   MONGODB_URI=your_mongodb_uri
   NEXT_PUBLIC_SUPABASE_URL=your_supabase_url
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
   SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key

   # Email (server-side SMTP)
   SMTP_HOST=your_smtp_host
   SMTP_PORT=your_smtp_port
   SMTP_USER=your_smtp_user
   SMTP_PASSWORD=your_smtp_password
   SMTP_FROM=your_smtp_from_email
   ```

   For the biomass report, use implicit TLS on port 465 or STARTTLS on port
   587. Older local configurations can use the equivalent `EMAIL_HOST`,
   `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS`, and `EMAIL_FROM` variables.
   If using Gmail with SMTP password authentication, use a Google app password.
   Put local credential overrides in an ignored environment file and restart
   the frontend to apply them.

   Biomass reports use a built-in interpretation template by default when no
   language model is configured. To enable OpenAI, set these in the frontend's
   ignored `.env.development.local` file and restart Next.js:

   ```env
   BIOMASS_REPORT_PROVIDER=openai
   OPENAI_API_KEY=your_server_side_key
   BIOMASS_REPORT_MODEL=gpt-4.1-mini
   ```

   For a lightweight local model, run an OpenAI-compatible chat server, such
   as Ollama with `ollama pull qwen2.5:3b`, and use:

   ```env
   BIOMASS_REPORT_PROVIDER=local
   BIOMASS_REPORT_LOCAL_BASE_URL=http://127.0.0.1:11434/v1
   BIOMASS_REPORT_MODEL=qwen2.5:3b
   ```

   To force the built-in template, set `BIOMASS_REPORT_PROVIDER=template`.
   Only numerical summary facts go to the configured model. The parcel
   coordinates and heatmap are not sent. The preview uses the template if the
   model is unavailable or returns an unusable answer.

4. Run the development server:
   ```bash
   npm run dev
   ```

5. Open [http://localhost:3000](http://localhost:3000) in your browser.

## Run on a Mac

Install Node.js 22 LTS, then run:

```bash
git clone https://github.com/huzaifa-jawad367/Biomass-Web-App.git
cd Biomass-Web-App/frontend
cp .env.example .env.local
npm ci
npm run dev
```

Fill in `.env.local` with your Supabase and Google Maps configuration before
starting the app. Transfer private credentials separately from your Windows
machine; local environment files are deliberately excluded from Git. Open
http://localhost:3000. If you already cloned the repository, run `git pull`
from the repository directory instead of cloning again.

Prediction also needs the Python API. The model weights and Earth Engine
credentials are not included in Git. Copy
`backend/models/biomassters-efficientnetv2-l-weights.pth` (about 526 MB) from
your Windows machine into the same directory on your Mac. Use Python 3.10
for the pinned PyTorch 1.13 dependencies:

```bash
cd ../backend
python3.10 -m venv .venv
source .venv/bin/activate
pip install -r api_requirements.txt
earthengine authenticate
export EARTH_ENGINE_PROJECT=your-google-cloud-project-id
export BIOMASS_API_TOKEN='<same token as frontend/.env.local>'
python app.py
```

The API defaults to http://127.0.0.1:8000. The original dependencies target
older Linux/CUDA systems; installing the pinned packages on Apple Silicon
may need platform-specific adjustments. Mac inference has not been verified.

## Deploy the frontend to Vercel

Import this GitHub repository into Vercel, select `frontend` as the root
directory, and choose the Next.js preset. Set production environment variables
using `frontend/.env.example` as a checklist. The required Supabase URL and
anonymous key must be present during the build. Configure the Google Maps
key to allow the deployed domain, and add the deployed URL to Supabase Auth's
site URL and redirect allowlist.

Alternatively, from `frontend`:

```bash
npx vercel login
npx vercel --prod
```

Set `BIOMASS_API_URL` on the frontend server to the **HTTPS** origin of the
separately hosted Python API. Set the same high-entropy `BIOMASS_API_TOKEN`
of at least 32 characters on both servers. The Next.js route verifies the
Supabase session before forwarding the request. The token stays on the
servers. Loopback HTTP is for running both services on the same machine.
Provision `MONGODB_URI` for prediction storage and survey features. Use
`BIOMASS_REPORT_PROVIDER=template` unless a production report provider is set.

Run one Python worker and one replica to enforce the prediction service's
process-wide limits. Put it behind a TLS reverse proxy and keep access to the
upstream private where possible. The service accepts one prediction at a time,
with at most two starts per user and six total per rolling minute. Use a
shared limiter before increasing the worker or replica count. The frontend
waits up to 270 seconds for the Python response.

Environment files were previously tracked. Removing them from the latest
revision does not remove older copies from Git history; rotate the credentials
that appeared there.

## Legacy survey ownership

Survey access uses the Supabase user ID stored in `ownerId`. Documents without
an owner ID remain in MongoDB and are excluded from user reads and deletes.
Before restoring a legacy survey, an authorized operator must verify the
creator from independent trusted evidence, such as an authenticated audit
event identifying both the survey and user. A matching `userEmail` on the old
document is insufficient because previous clients could supply that field.
Record the evidence, then assign only the verified Supabase user ID to that
specific document. Leave unverifiable documents inaccessible. The deployment
does not migrate or delete legacy data automatically.

## Biomass report delivery

Report email accepts an owned prediction or saved survey ID. The server uses
stored prediction data to assemble the message and only sends it to the signed-in
user's email. Unsaved predictions expire after one hour. A legacy survey can be
emailed after recalculating it. Send attempts are limited to five per user and
50 across the project per UTC day through shared MongoDB counters. An attempt
that reaches the mail provider still counts if delivery fails.

## Frontend scripts

- `npm run dev` - Start development server
- `npm run build` - Build for production
- `npm run start` - Start production server
- `npm run lint` - Run ESLint

## Project Structure

```
frontend/
├── app/                    # Next.js app directory (pages and layouts)
├── components/            # Reusable UI components
│   ├── ui/               # Basic UI components
│   └── [feature]/        # Feature-specific components
├── lib/                  # Utility functions and configurations
│   ├── db/              # Database configurations
│   └── utils/           # Helper utilities
├── models/              # Database models and schemas
├── public/              # Static assets
├── utils/               # Helper functions and hooks
├── .env.local          # Environment variables (not in git)
├── next.config.mjs     # Next.js configuration
├── tailwind.config.js  # Tailwind CSS configuration
└── tsconfig.json       # TypeScript configuration
```

## Contributing

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add some amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## License

This project is licensed under the MIT License - see the LICENSE file for details.
