<?php

namespace Tests\Feature;

use App\Console\Commands\GenerateDrManifestCommand;
use App\Support\Security\DrSecurityOutboxService as Journal;
use Tests\TestCase;

class P6c4FinalReplayProjectionTest extends TestCase
{
    private function project(array $events): array
    {
        return (new \ReflectionMethod(GenerateDrManifestCommand::class, 'projectManifestPayload'))
            ->invoke(app(GenerateDrManifestCommand::class), $events, []);
    }

    private function user(string $type = 'user.iam_changed', string $reason = 'updated'): array
    {
        return ['event_type' => $type, 'payload' => [
            'id' => 17, 'identity' => Journal::replayIdentity('synthetic-user'),
            'is_active' => $type === 'user.iam_changed', 'role' => 'user', 'reason' => $reason,
        ]];
    }

    private function membership(string $action, array $units, ?string $role = 'office_admin'): array
    {
        return ['event_type' => 'drive_unit_member.changed', 'payload' => [
            'user_id' => 17, 'action' => $action, 'unit_ids' => $units, 'role' => $role,
            'user_identity' => Journal::replayIdentity('synthetic-user'),
            'unit_slugs' => array_combine($units, array_map(static fn (int $unit): string => 'synthetic-'.$unit, $units)),
        ]];
    }

    public function test_transfer_replaces_only_office_admin_assignment_in_projection(): void
    {
        $result = $this->project([
            $this->user(),
            $this->membership('assigned', [1]),
            $this->membership('assigned', [3], 'viewer'),
            $this->membership('revoked', [1], null),
            $this->membership('assigned', [2]),
        ]);
        $this->assertSame([17 => 2], $result['office_admin_assignments']);
        $this->assertSame([3 => 'viewer', 2 => 'office_admin'], array_column($result['unit_members'], 'role', 'drive_unit_id'));
        $this->assertSame([['user_id' => 17, 'drive_unit_id' => 1, 'role' => null]], $result['unit_member_removals']);
        $this->assertSame('user', $result['users'][0]['role']);
    }

    public function test_null_role_revocations_downgrade_and_later_grant_are_applied_in_order(): void
    {
        $result = $this->project([
            $this->user(),
            $this->membership('assigned', [1]),
            $this->membership('downgraded', [1], 'viewer'),
            $this->membership('assigned', [2], 'editor'),
            $this->membership('revoked_all', [], null),
            $this->membership('assigned', [1], 'viewer'),
        ]);
        $this->assertSame([], $result['office_admin_assignments']);
        $this->assertSame([1 => 'viewer'], array_column($result['unit_members'], 'role', 'drive_unit_id'));
        $this->assertSame([['user_id' => 17, 'drive_unit_id' => null, 'role' => null]], $result['unit_member_removals']);
    }

    public function test_only_explicit_restoration_can_clear_a_deletion_tombstone(): void
    {
        $events = [
            $this->user(),
            $this->membership('assigned', [1]),
            $this->user('user.deleted'),
            $this->user(),
            $this->membership('assigned', [2]),
        ];
        $tombstone = $this->project($events);
        $this->assertFalse($tombstone['users'][0]['is_active']);
        $this->assertSame([17], $tombstone['user_tombstones']);
        $this->assertSame([], $tombstone['unit_members']);

        $restored = $this->project([...$events, $this->user(reason: 'restored'), $this->membership('assigned', [2])]);
        $this->assertTrue($restored['users'][0]['is_active']);
        $this->assertSame([], $restored['user_tombstones']);
        $this->assertSame([17 => 2], $restored['office_admin_assignments']);
    }

    public function test_employee_deactivation_clears_stale_membership_until_a_later_authoritative_grant(): void
    {
        $employee = static fn (bool $active) => ['event_type' => 'employee.snapshot', 'payload' => [
            'id' => 71, 'identity' => Journal::replayIdentity('synthetic-user'), 'is_active' => $active,
        ]];
        $events = [$this->user(), $this->membership('assigned', [1]), $employee(false)];
        $this->assertSame([], $this->project($events)['unit_members']);
        $reactivated = $this->project([...$events, $employee(true), $this->user(), $this->membership('assigned', [2])]);
        $this->assertSame([17 => 2], $reactivated['office_admin_assignments']);
        $this->assertSame([2], array_column($reactivated['unit_members'], 'drive_unit_id'));
    }

    public function test_unknown_unit_scope_cannot_be_converted_to_blanket_removal(): void
    {
        $this->expectExceptionMessage('invalid_membership_event_scope');
        $this->project([$this->user(), $this->membership('revoked', [], null)]);
    }
}
