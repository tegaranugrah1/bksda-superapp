<?php

namespace Tests\Support\DriveE2E;

/**
 * Pencatat evidence terstruktur & auto-redacting untuk Stage 3A AS-IS Characterization.
 * Setiap catatan disanitasi rekursif agar kredensial, bearer token, public token,
 * dan presigned signature tidak pernah tertulis ke artefak JSON atau laporan.
 */
class Stage3aEvidenceRecorder
{
    private string $suite;
    private string $runId;
    private string $filePrefix;
    /** @var list<string> */
    private array $secrets = [];
    /** @var list<array<string, mixed>> */
    private array $records = [];

    public function __construct(string $suite, string $runId, string $filePrefix = 'stage3a')
    {
        $this->suite = preg_replace('/[^a-zA-Z0-9_-]/', '', $suite) ?: 'suite';
        $this->runId = $runId;
        $this->filePrefix = preg_replace('/[^a-zA-Z0-9_-]/', '', $filePrefix) ?: 'stage3a';
    }

    public function registerSecrets(array $secrets): void
    {
        foreach ($secrets as $s) {
            if (is_string($s) && strlen($s) >= 6 && ! in_array($s, $this->secrets, true)) {
                $this->secrets[] = $s;
            }
        }
    }

    /**
     * @param  array<string, mixed>  $entry
     */
    public function record(array $entry): void
    {
        $normalized = array_merge([
            'tc_id' => 'TC-UNKNOWN',
            'layer' => 'Layer-2-Integration',
            'req_ref' => '',
            'gap_ref' => '',
            'as_is_status' => 'PASS',
            'to_be_status' => 'PASS',
            'actor' => '',
            'target' => '',
            'method' => '',
            'endpoint' => '',
            'http_status' => null,
            'response_excerpt' => '',
            'db_before' => [],
            'db_after' => [],
            'storage_state' => [],
            'quota_state' => [],
            'audit_log_delta' => 0,
            'side_effects' => [],
            'expected_to_be' => '',
            'actual_as_is' => '',
            'source_refs' => [],
            'severity' => 'Info',
            'notes' => '',
            'recorded_at' => gmdate('c'),
        ], $entry);

        $this->records[] = $this->redact($normalized);
    }

    /**
     * @param  array<string, mixed>  $meta
     */
    public function flush(array $meta = []): string
    {
        $runsDir = IntegrityAndCleanupService::storageRoot() . DIRECTORY_SEPARATOR . 'runs';
        if (! is_dir($runsDir)) {
            mkdir($runsDir, 0775, true);
        }

        $payload = [
            'run_id' => $this->runId,
            'suite' => $this->suite,
            'generated_at' => gmdate('c'),
            'meta' => $this->redact($meta),
            'total_records' => count($this->records),
            'records' => $this->records,
        ];

        $json = json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        if ($json === false) {
            throw new \RuntimeException('Gagal serialisasi evidence JSON untuk ' . $this->suite);
        }

        foreach ($this->secrets as $sec) {
            if (str_contains($json, $sec)) {
                $json = str_replace($sec, '[REDACTED_SECRET]', $json);
            }
        }

        $path = $runsDir . DIRECTORY_SEPARATOR . "{$this->filePrefix}-evidence-{$this->suite}.json";
        $tmp = $path . '.tmp.' . getmypid();
        file_put_contents($tmp, $json, LOCK_EX);
        rename($tmp, $path);

        return $path;
    }

    public function redact(mixed $value): mixed
    {
        if (is_array($value)) {
            $out = [];
            foreach ($value as $k => $v) {
                $kStr = (string) $k;
                if (is_string($k) && $this->isSensitiveKey($kStr)) {
                    $out[$k] = '[REDACTED]';
                } else {
                    $out[$k] = $this->redact($v);
                }
            }

            return $out;
        }

        if (! is_string($value)) {
            return $value;
        }

        $s = $value;
        foreach ($this->secrets as $sec) {
            if ($sec !== '' && str_contains($s, $sec)) {
                $s = str_replace($sec, '[REDACTED_SECRET]', $s);
            }
        }

        $patterns = [
            '/(Bearer\s+)[A-Za-z0-9|_\-.\/+=]+/i' => '$1[REDACTED]',
            '/([?&](?:X-Amz-Signature|X-Amz-Credential|X-Amz-Security-Token|signature|token|access_token)=)[^&\s"\']+/i' => '$1[REDACTED]',
            '/(\/drive\/s\/)[a-f0-9]{16,}/i' => '$1[REDACTED_TOKEN]',
            '/\b\d+\|[A-Za-z0-9]{20,}\b/' => '[REDACTED_SANCTUM_TOKEN]',
        ];
        foreach ($patterns as $regex => $repl) {
            $s = (string) preg_replace($regex, $repl, $s);
        }

        return $s;
    }

    private function isSensitiveKey(string $key): bool
    {
        $lower = strtolower($key);
        $safeKeys = [
            'has_password', 'token_count', 'token_revoked_count', 'tokens_count',
            'ttl_minutes', 'ttl_seconds', 'token_length', 'password_protected',
            'expires_in_minutes',
        ];
        if (in_array($lower, $safeKeys, true)) {
            return false;
        }

        return preg_match('/^(?:.*_)?(password|secret|bearer|plain_?text_?token|access_token|refresh_token|api_key|public_url|download_url|presigned_url|signed_url|url|token|signature|cookie)$/', $lower) === 1
            && ! str_contains($lower, 'endpoint');
    }
}
