<?php

namespace App\Events;

use App\Models\PortalNotification;
use App\Models\User;
use App\Support\Security\DrRecoveryGate;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;
use Illuminate\Contracts\Broadcasting\ShouldRescue;
use Illuminate\Contracts\Events\ShouldDispatchAfterCommit;
use Illuminate\Queue\SerializesModels;

class PortalNotificationCreated implements ShouldBroadcast, ShouldDispatchAfterCommit, ShouldRescue
{
    use SerializesModels;

    public function __construct(public PortalNotification $notification)
    {
    }

    public function broadcastWhen(): bool
    {
        return ! DrRecoveryGate::isLocked();
    }

    /**
     * Get the channels the event should broadcast on.
     */
    public function broadcastOn(): array
    {
        if (DrRecoveryGate::isLocked()) {
            return [];
        }

        $user = User::find($this->notification->user_id);
        $channels = [];
        foreach ($user?->broadcastTokenIds() ?? [] as $tokenId) {
            $channels[] = new PrivateChannel('App.Models.User.'.$user->id.'.'.$tokenId);
        }

        return $channels;
    }

    /**
     * The event's broadcast name.
     */
    public function broadcastAs(): string
    {
        return 'notification.created';
    }

    /**
     * Get the data to broadcast.
     */
    public function broadcastWith(): array
    {
        return [
            'id' => $this->notification->id,
            'title' => $this->notification->title,
            'message' => $this->notification->message,
            'type' => $this->notification->type,
            'action_tab' => $this->notification->action_tab,
            'reference_id' => $this->notification->reference_id,
            'data' => $this->notification->data,
            'created_at' => $this->notification->created_at?->toISOString() ?? now()->toISOString(),
        ];
    }
}
