# GachiArcade v5.0 — Anti-Slop Design Gate Checker
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts/check-anti-slop.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/check-anti-slop.ps1 -Strict
param(
  [switch]$Strict
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

$coreCssFiles = @(
  'css/tokens.css',
  'css/base.css',
  'css/components.css',
  'css/modals.css',
  'css/shell-desktop.css',
  'css/shell-mobile.css'
) | Where-Object { Test-Path (Join-Path $root $_) }

$violations = New-Object System.Collections.Generic.List[string]

function Add-Violation([string]$File, [int]$Line, [string]$Rule, [string]$Text) {
  $trimmed = $Text.Trim()
  if ($trimmed.Length -gt 120) { $trimmed = $trimmed.Substring(0, 120) + '...' }
  $violations.Add("[$Rule] ${File}:${Line} -> $trimmed")
}

foreach ($rel in $coreCssFiles) {
  $full = Join-Path $root $rel
  $lines = Get-Content -Path $full -Encoding UTF8
  $inUtilityImportant = $false
  $inComment = $false

  for ($i = 0; $i -lt $lines.Count; $i++) {
    $lineNo = $i + 1
    $raw = $lines[$i]

    # Strip single-line and multi-line comments for accurate rule checks
    $code = $raw
    if ($inComment) {
      if ($code -match '\*/') {
        $code = $code -replace '^.*?\*/', ''
        $inComment = $false
      } else {
        continue
      }
    }
    $code = $code -replace '/\*.*?\*/', ''
    if ($code -match '/\*') {
      $code = $code -replace '/\*.*$', ''
      $inComment = $true
    }
    if ([string]::IsNullOrWhiteSpace($code)) { continue }

    # Track allowlisted utility block (.hidden, [hidden], .sr-only)
    if ($rel -eq 'css/base.css' -and $code -match '@layer\s+utilities') {
      $inUtilityImportant = $true
    }

    # 1. !important ban (except base.css utilities layer)
    if ($code -match '!important' -and -not $inUtilityImportant) {
      Add-Violation $rel $lineNo 'NO_IMPORTANT' $raw
    }

    # 2. backdrop-filter ban (glassmorphism slop)
    if ($code -match 'backdrop-filter\s*:') {
      Add-Violation $rel $lineNo 'NO_GLASSMORPHISM' $raw
    }

    # 3. gradient ban in core chrome CSS
    if ($code -match '(linear|radial|conic)-gradient\s*\(') {
      Add-Violation $rel $lineNo 'NO_CORE_GRADIENT' $raw
    }

    # 4. literal border-radius: 999px (must use var(--radius-round) on approved elements)
    if ($code -match 'border-radius\s*:\s*999\d*px') {
      Add-Violation $rel $lineNo 'NO_LITERAL_PILL' $raw
    }

    # 5. neo-brutalist black borders
    if ($code -match 'border(-top|-right|-bottom|-left)?\s*:[^;]*(#111111|#09090b|#000000|\bblack\b)') {
      Add-Violation $rel $lineNo 'NO_BLACK_BORDER' $raw
    }

    # 6. raw hex colors outside css/tokens.css
    if ($rel -ne 'css/tokens.css' -and $code -match '#[0-9a-fA-F]{3,8}\b') {
      Add-Violation $rel $lineNo 'NO_RAW_HEX' $raw
    }

    # 7. unreadable font-size < 11px / 0.6875rem
    if ($code -match 'font-size\s*:\s*([0-9]*\.?[0-9]+)(px|rem)') {
      $val = [double]$Matches[1]
      $unit = $Matches[2]
      if (($unit -eq 'px' -and $val -lt 11) -or ($unit -eq 'rem' -and $val -lt 0.6875)) {
        Add-Violation $rel $lineNo 'MIN_FONT_SIZE_11PX' $raw
      }
    }

    # 8. var(--radius-round) sanity check (outside tokens.css definition)
    if ($rel -ne 'css/tokens.css' -and $code -match 'border-radius\s*:[^;]*var\(--radius-round\)') {
      # Checked against known round selectors only via manual review note in strict mode
    }
  }
}

# 9. Strict Phase 3+ checks on index.html & js/ui*
if ($Strict) {
  $indexPath = Join-Path $root 'index.html'
  if (Test-Path $indexPath) {
    $idxLines = Get-Content -Path $indexPath -Encoding UTF8
    for ($i = 0; $i -lt $idxLines.Count; $i++) {
      if ($idxLines[$i] -match 'compat-stubs|compat-hidden') {
        Add-Violation 'index.html' ($i + 1) 'NO_COMPAT_STUBS' $idxLines[$i]
      }
    }
  }
  $uiFiles = Get-ChildItem -Path (Join-Path $root 'js') -Filter '*.js' -Recurse |
    Where-Object { $_.FullName -notmatch '\\games\\' -and $_.Name -ne 'i18n.js' }
  foreach ($uf in $uiFiles) {
    $relPath = $uf.FullName.Substring($root.Length + 1).Replace('\', '/')
    $uLines = Get-Content -Path $uf.FullName -Encoding UTF8
    for ($i = 0; $i -lt $uLines.Count; $i++) {
      if ($uLines[$i] -match 'new\s+MutationObserver\s*\(') {
        Add-Violation $relPath ($i + 1) 'NO_MUTATION_OBSERVER' $uLines[$i]
      }
    }
  }
}

Write-Host "Checked core CSS files ($($coreCssFiles.Count)): $($coreCssFiles -join ', ')"
if ($Strict) { Write-Host "Mode: STRICT (Phase 3+ gates enabled)" } else { Write-Host "Mode: STANDARD (Core CSS gates)" }

if ($violations.Count -gt 0) {
  Write-Host "`nFAILED: $($violations.Count) anti-slop violation(s) found:" -ForegroundColor Red
  foreach ($v in $violations) { Write-Host "  - $v" -ForegroundColor Yellow }
  exit 1
}

Write-Host "PASSED: 0 anti-slop violations." -ForegroundColor Green
exit 0
