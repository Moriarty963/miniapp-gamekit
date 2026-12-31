# Security policy

This package handles client-side viewport, input and frame timing, not authentication. It does not validate Telegram user identity. Never trust host state or Telegram `initDataUnsafe` on a server. Follow the [official validation guidance](https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app).

Please report ordinary bugs in Issues. For suspected security vulnerabilities, use GitHub's private security reporting if available; otherwise open an issue asking for a private contact without publishing exploitation details, credentials or user data. The project is experimental, currently maintained on a best-effort basis.
