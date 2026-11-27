#!/bin/sh
set -eu

REVERB_PID=""

is_reverb_running() {
    [ -n "${REVERB_PID}" ] || return 1
    if ! kill -0 "${REVERB_PID}" 2>/dev/null; then
        wait "${REVERB_PID}" 2>/dev/null || true
        return 1
    fi
    if [ -r "/proc/${REVERB_PID}/stat" ] && grep -q ") Z " "/proc/${REVERB_PID}/stat" 2>/dev/null; then
        wait "${REVERB_PID}" 2>/dev/null || true
        return 1
    fi
    return 0
}

stop_reverb() {
    if is_reverb_running; then
        kill -TERM "${REVERB_PID}" 2>/dev/null || true
        WAIT_COUNT=0
        while is_reverb_running && [ "${WAIT_COUNT}" -lt 5 ]; do
            sleep 1
            WAIT_COUNT=$((WAIT_COUNT + 1))
        done
        if is_reverb_running; then
            kill -KILL "${REVERB_PID}" 2>/dev/null || true
            wait "${REVERB_PID}" 2>/dev/null || true
        fi
    fi
    REVERB_PID=""
}

on_signal() {
    stop_reverb
    exit 0
}

trap on_signal TERM INT

is_gate_open() {
    php /var/www/artisan drive:dr-reconcile --status >/dev/null 2>&1
}

while true; do
    if ! is_gate_open; then
        stop_reverb
        sleep 3
        continue
    fi

    if ! is_reverb_running; then
        php /var/www/artisan reverb:start "$@" &
        REVERB_PID=$!
    fi

    sleep 3
    if ! is_gate_open; then
        stop_reverb
    fi
done
