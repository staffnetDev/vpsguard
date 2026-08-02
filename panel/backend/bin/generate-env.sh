#!/bin/bash
# Generates a .env with a strong JWT secret and a random admin password.
# The password is printed once — save it. Leaving ADMIN_PASSWORD blank would
# make the panel generate one on first boot instead.
ENV_FILE="$(dirname "$0")/../.env"
if [ ! -f "$ENV_FILE" ]; then
  JWT=$(node -e "console.log(require('crypto').randomBytes(48).toString('hex'))")
  PASS=$(node -e "console.log(require('crypto').randomBytes(9).toString('base64url'))")
  cat > "$ENV_FILE" << EOF
JWT_SECRET=$JWT
ADMIN_USER=admin
ADMIN_PASSWORD=$PASS
PORT=3000
PANEL_URL=http://localhost:3000
EOF
  echo "Generated .env"
  echo "  Admin password: $PASS  (change it after first login)"
else
  echo ".env already exists"
fi
