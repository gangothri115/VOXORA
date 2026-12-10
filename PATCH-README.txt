VOXORA CALL REGRESSION PATCH

This patch is based on the uploaded VOXORA-updated.zip project snapshot.
It contains only these changed files:
  frontend/src/main.jsx
  frontend/public/screens/calling.html
  backend/tests/test_calling_controls.py
  backend/tests/test_database_config.py

Apply from the extracted project root (for example ~/Downloads/voxora):
  unzip -o ~/Downloads/VOXORA-call-regression-patch.zip -d .

Then run:
  cd backend && python3 -m pytest tests -v
  cd ../frontend && npm run build

The patch does not change config.js, vercel.json, authentication, contacts,
backend routes, database models, Neon configuration, or deployment settings.
It does not perform migrations, commits, pushes, or deployment.

Validation note: the patch's inline calling-page JavaScript syntax, main.jsx
JSX syntax, and 12 static calling regression checks were verified in the
patching environment. Full backend tests, Vite production build, and live
two-user browser/device calling could not be rerun here because the isolated
patching environment does not contain the project's Python dependencies or
frontend node_modules and cannot reach package registries. Run the commands
above on the project machine. Playwright browser tests may be skipped if
Playwright/Chromium are not installed.
