#!/bin/sh
set -eu

mkdir -p \
    /var/www/storage/framework/cache/data \
    /var/www/storage/framework/sessions \
    /var/www/storage/framework/views \
    /var/www/storage/logs \
    /var/www/bootstrap/cache

sed -i 's/listen = 127.0.0.1:9000/listen = 0.0.0.0:9000/g' /usr/local/etc/php-fpm.d/www.conf 2>/dev/null || true

if [ -n "${PHP_FPM_WORKERS:-}" ] && [ -d /usr/local/etc/php-fpm.d ]; then
    FPM_PM="${PHP_FPM_PM:-dynamic}"
    FPM_MAX="${PHP_FPM_WORKERS}"
    FPM_START="${PHP_FPM_START_SERVERS:-4}"
    FPM_MIN="${PHP_FPM_MIN_SPARE_SERVERS:-4}"
    FPM_MAX_SPARE="${PHP_FPM_MAX_SPARE_SERVERS:-8}"
    FPM_REQ="${PHP_FPM_MAX_REQUESTS:-500}"
    {
        echo "[www]"
        echo "listen = 0.0.0.0:9000"
        echo "pm = ${FPM_PM}"
        echo "pm.max_children = ${FPM_MAX}"
        if [ "${FPM_PM}" = "dynamic" ]; then
            echo "pm.start_servers = ${FPM_START}"
            echo "pm.min_spare_servers = ${FPM_MIN}"
            echo "pm.max_spare_servers = ${FPM_MAX_SPARE}"
        fi
        echo "pm.max_requests = ${FPM_REQ}"
        echo "clear_env = no"
    } > /usr/local/etc/php-fpm.d/zz-runtime-pool.conf
fi

if [ "${SKIP_MIGRATIONS:-false}" != "true" ]; then
    if php /var/www/artisan drive:dr-reconcile --status >/dev/null 2>&1; then
        php /var/www/artisan migrate --force || exit 1
    else
        echo "FAIL-CLOSED: DR Recovery Gate terkunci, migrate --force diblokir."
    fi
fi

OPTIMIZE_FLAG="${APP_OPTIMIZE_ON_BOOT:-}"
if [ -z "${OPTIMIZE_FLAG}" ] && [ "${APP_ENV:-}" = "production" ]; then
    OPTIMIZE_FLAG="true"
fi

if [ "${OPTIMIZE_FLAG}" = "true" ] || [ "${OPTIMIZE_FLAG}" = "1" ]; then
    php /var/www/artisan config:cache || exit 1
    php /var/www/artisan route:cache || exit 1
else
    php /var/www/artisan config:clear >/dev/null 2>&1 || true
    php /var/www/artisan route:clear >/dev/null 2>&1 || true
fi

chown -R www-data:www-data /var/www/storage /var/www/bootstrap/cache

if [ "$#" -gt 0 ]; then
    exec "$@"
fi

php-fpm &
exec nginx -g "daemon off;"
