<!DOCTYPE html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
        <meta name="robots" content="noindex">
        <title>StockFlow : mode hors ligne</title>
        <meta name="theme-color" content="#1f2937">
        <link rel="manifest" href="/manifest.json">
        <link rel="icon" href="/icons/icon-192.png">
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
        <style>[x-cloak] { display: none !important; }</style>
        @vite(['resources/css/app.css', 'resources/js/offline/main.js'])
    </head>
    <body class="font-sans antialiased bg-gray-100 text-gray-900">
        {{ $slot }}
    </body>
</html>