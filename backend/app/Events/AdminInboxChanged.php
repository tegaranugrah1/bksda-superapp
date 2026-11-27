<?php

namespace App\Events;

use App\Models\User;
use App\Support\Security\DrRecoveryGate;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;
use Illuminate\Contracts\Broadcasting\ShouldRescue;
use Illuminate\Contracts\Events\ShouldDispatchAfterCommit;
use Illuminate\Queue\SerializesModels;

class AdminInboxChanged implements ShouldBroadcast, ShouldDispatchAfterCommit, ShouldRescue
{
    use SerializesModels;

    public function __construct(
        public string $module,
        public string $action = 'updated',
        public ?string $referenceId = null
    ) {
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
        if (DrRecoveryGate::isLocked() || ! in_array($this->module, ['surat_tugas', 'kepegawaian', 'bmn'], true)) {
            return [];
        }

        $channels = [];
        $aliases = $this->module === 'surat_tugas' ? ['surat_tugas', 'kepegawaian', 'surat-tugas'] : [$this->module];
        $users = User::where('is_active', true)
            ->where(function ($query) use ($aliases) {
                $query->whereIn('role', ['admin', 'super_admin']);
                foreach ($aliases as $alias) {
                    $query->orWhere('module_roles->'.$alias, 'admin');
                }
            })->cursor();
        foreach ($users as $user) {
            if (! $user->canAccessAdminInbox($this->module)) {
                continue;
            }

            foreach ($user->broadcastTokenIds() as $tokenId) {
                $channels[] = new PrivateChannel('admin.inbox.'.$this->module.'.'.$tokenId);
            }
        }

        return $channels;
    }

    /**
     * The event's broadcast name.
     */
    public function broadcastAs(): string
    {
        return 'inbox.changed';
    }

    /**
     * Get the data to broadcast.
     * Note: Per security-audit & ponytail guidelines, payload is minimal.
     * Sensitive details are refetched via authorized REST endpoints.
     */
    public function broadcastWith(): array
    {
        return [
            'module' => $this->module,
            'action' => $this->action,
            'reference_id' => $this->referenceId,
            'timestamp' => now()->toISOString(),
        ];
    }
}
