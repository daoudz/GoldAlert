<?php
// Trigger alerts.yml on daoudz/GoldAlert via the GitHub workflow_dispatch API.
// Runs from a Hostinger cron job. Upload this file to the hosting home directory
// (NOT inside public_html) together with a ~/.github-dispatch-token file.

$workflow = 'alerts.yml';
$repo = 'daoudz/GoldAlert';
$tokenFile = getenv('HOME') . '/.github-dispatch-token';

if (!is_readable($tokenFile)) {
    fwrite(STDERR, "Token file missing: $tokenFile\n");
    exit(1);
}
$token = trim(file_get_contents($tokenFile));

$ch = curl_init("https://api.github.com/repos/$repo/actions/workflows/$workflow/dispatches");
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => json_encode(['ref' => 'main']),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => [
        "Authorization: Bearer $token",
        'Accept: application/vnd.github+json',
        'Content-Type: application/json',
        'User-Agent: goldalert-hostinger-cron',
    ],
]);
curl_exec($ch);
$code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
curl_close($ch);

echo date('c') . " dispatch $workflow -> HTTP $code\n";
exit($code === 204 ? 0 : 1);
