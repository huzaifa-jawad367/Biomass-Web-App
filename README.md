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

## Local setup (including macOS)

Install Node.js 22, then run:

```bash
git clone https://github.com/huzaifa-jawad367/Biomass-Web-App.git
cd Biomass-Web-App/frontend
cp .env.example .env.local
npm ci
```

Use `frontend/.env.example` as the configuration checklist. Fill in
`.env.local` with your Supabase, Clerk and Google Maps settings, plus
MongoDB and SMTP for features that need them. Keep private values in ignored
environment files. Run `npm run dev` and open http://localhost:3000.

For SMTP use implicit TLS on port 465 or STARTTLS on port 587. Existing
`EMAIL_*` values are supported as aliases for the biomass report. If you use
Gmail with password authentication, use a Google app password.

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

## Rotate credentials exposed in Git history

Older revisions contained private environment values. At each affected
provider, verify whether the old credential has already been revoked. Rotate
any still-active database, email or Clerk secrets and any other active private
keys from those revisions. Put the replacements in Vercel and local secrets,
redeploy, and verify the dependent services with the replacement credentials.
Record the provider's revocation confirmation without including the values.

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

The report preview uses an owned, verified result and a deterministic
interpretation by default. Optional OpenAI and local provider settings are in
`frontend/.env.example`. An enabled provider receives only summary facts and
can select from approved text for those facts. The app falls back to the
template when generation fails or exceeds the daily model budget of ten
requests per user and 100 per project.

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
