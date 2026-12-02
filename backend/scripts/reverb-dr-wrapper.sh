#!/bin/sh
set -eu

REVERB_PID=""
SLEEP_PID=""
STOPPING=0

interruptible_sleep() {
    sleep "$1" &
    SLEEP_PID=$!
    wait "${SLEEP_PID}" 2>/dev/null || true
    SLEEP_PID=""
}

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
        fi
        wait "${REVERB_PID}" 2>/dev/null || true
    fi
    REVERB_PID=""
}

on_signal() {
    STOPPING=1
    if [ -n "${SLEEP_PID}" ]; then
        kill -TERM "${SLEEP_PID}" 2>/dev/null || true
        wait "${SLEEP_PID}" 2>/dev/null || true
        SLEEP_PID=""
    fi
    stop_reverb
    exit 0
}

trap on_signal TERM INT QUIT

is_gate_open() {
    php /var/www/artisan drive:dr-reconcile --status >/dev/null 2>&1
}

while [ "${STOPPING}" -eq 0 ]; do
    if ! is_gate_open; then
        stop_reverb
        interruptible_sleep 3
        continue
    fi

    [ "${STOPPING}" -eq 0 ] || break

    if ! is_reverb_running; then
        php /var/www/artisan reverb:start "$@" &
        REVERB_PID=$!
    fi

    interruptible_sleep 3
    if [ "${STOPPING}" -eq 0 ] && ! is_gate_open; then
        stop_reverb
    fi
done
