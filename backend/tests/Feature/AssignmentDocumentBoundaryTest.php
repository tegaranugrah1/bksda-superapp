<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Support\Archive\AssignmentDocumentValidator;
use Illuminate\Support\Facades\Storage;
use Tests\Support\SyntheticPdf;
use Tests\TestCase;

final class AssignmentDocumentBoundaryTest extends TestCase
{
    public function test_poppler_enforces_fifty_page_boundary(): void
    {
        if (PHP_OS_FAMILY !== 'Linux' || ! is_executable('/usr/bin/pdfinfo') || ! is_executable('/usr/bin/pdftoppm')) {
            $this->markTestSkipped('Requires the pinned Linux Poppler runtime.');
        }

        Storage::fake('local');
        $fifty = SyntheticPdf::document('fifty pages', 50);
        Storage::disk('local')->put('50.pdf', $fifty);
        Storage::disk('local')->put('51.pdf', SyntheticPdf::document('fifty-one pages', 51));

        $this->assertSame(hash('sha256', $fifty), AssignmentDocumentValidator::validatedSha256('local', '50.pdf', 'pdf'));
        $this->assertNull(AssignmentDocumentValidator::validatedSha256('local', '51.pdf', 'pdf'));
    }
}
