# Security

Dualview web runs locally and reads transactions. It holds no keys and submits nothing.

## Reporting a vulnerability

Use GitHub's private vulnerability reporting on this repository (Security tab). Include the
version, the steps to reproduce and, if relevant, a public or synthetic transaction. Please do
not open a public issue for a vulnerability, and do not send secret keys or private RPC
credentials.

## Notes

- The server binds to `127.0.0.1`, serves only static files and `config.json`, accepts GET and
  HEAD, and rejects requests whose `Host` header is not a loopback name.
- A hash lookup sends the hash from your browser to the RPC server you choose.
- `--rpc-url` is served to the page by the local server so that an API key in it stays out of
  the address bar and history.
