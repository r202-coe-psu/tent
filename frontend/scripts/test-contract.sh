#!/bin/sh
# Contract suites (`src/**/*.contract.ts`): the app's data layer against a real CouchDB.
#
#   pnpm test:contract                       today's path: the app talks to CouchDB directly
#   pnpm test:contract src/lib/db            only some files (any Vitest argument works)
#   CONTRACT_APP_URL=http://localhost:9100/couch pnpm test:contract
#                                            the same cases through a service in front of CouchDB;
#                                            point that service at http://localhost:15984
#                                            (incident.contract: with MODULE_ROUTES=incidents=legacy)
#   CONTRACT_API_URL=http://localhost:9100 pnpm test:contract incident.contract
#                                            features with an adapter for FastAPI run their cases
#                                            through /api/v1 of that service instead
#
# A new, empty CouchDB container is started for the run and removed afterwards. Nothing here reads
# or writes the CouchDB of your `.env`.
#   CONTRACT_COUCH_PORT   host port of that container (default 15984)
set -eu

port="${CONTRACT_COUCH_PORT:-15984}"
name="tent-contract-couchdb-$port"
base="127.0.0.1:$port"

export COUCHDB_ADMIN_URL="http://admin:contract@$base"
export PUBLIC_COUCHDB_URL="${CONTRACT_APP_URL:-http://$base}"
export PUBLIC_COUCH_PROXY=
# One slash too many would be another path to FastAPI.
export CONTRACT_API_URL="${CONTRACT_API_URL:-}"
CONTRACT_API_URL="${CONTRACT_API_URL%/}"

docker run --detach --rm --name "$name" --publish "$base:5984" \
	--env COUCHDB_USER=admin --env COUCHDB_PASSWORD=contract couchdb:3.5 >/dev/null
trap 'docker rm --force "$name" >/dev/null 2>&1' EXIT INT TERM

tries=0
until curl --silent --fail --output /dev/null "http://$base/_up"; do
	tries=$((tries + 1))
	if [ "$tries" -ge 60 ]; then
		echo "CouchDB did not start on port $port" >&2
		exit 1
	fi
	sleep 1
done
curl --silent --fail --output /dev/null --request POST "$COUCHDB_ADMIN_URL/_cluster_setup" \
	--header 'Content-Type: application/json' \
	--data '{"action":"enable_single_node","bind_address":"0.0.0.0","username":"admin","password":"contract","port":5984}'

# The central databases, set up by the same script that sets them up on a real server.
pnpm exec tsx --tsconfig .svelte-kit/tsconfig.json scripts/sync-central-db.ts --write --confirm \
	>/dev/null

pnpm exec vitest run --config vitest.contract.config.ts "$@"
