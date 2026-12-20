set -eu
export DATABASE_URL="postgresql://$OWNER@postgres/$OWNER"
exec "$@"
