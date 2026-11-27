<?php

use App\Models\User;
use App\Support\Security\DrRecoveryGate;
use Illuminate\Support\Facades\Broadcast;

Broadcast::channel('App.Models.User.{id}.{tokenId}', function (User $user, string $id, string $tokenId) {
    if (DrRecoveryGate::isLocked()) {
        return false;
    }

    return (string) $user->getKey() === $id && $user->canUseBroadcastToken($tokenId);
});

Broadcast::channel('admin.inbox.{module}.{tokenId}', function (User $user, string $module, string $tokenId) {
    if (DrRecoveryGate::isLocked()) {
        return false;
    }

    return $user->canAccessAdminInbox($module) && $user->canUseBroadcastToken($tokenId);
});
