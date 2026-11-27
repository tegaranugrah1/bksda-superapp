<?php

namespace App\Support\Security;

/**
 * Exception fail-closed saat eksekusi job dibekukan karena DR Recovery Gate aktif.
 */
class DrRecoveryGatePausedException extends \RuntimeException {}
