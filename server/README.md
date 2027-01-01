# Folium sync server

This server is optional. It tells your devices at once that there is something new, so that
they look at your repo right away. It never gets your notes. Folium works without it.

## What you need

- A computer that is always on, with Docker.
- A name on the internet that points to it, for example `sync.example.org`.
- An https proxy: a program that takes the calls from the internet, adds https, and hands
  them on to the server.

## Set it up

Make a folder on the computer and put [`compose.yaml`](compose.yaml) into it, or
[`compose.traefik.yaml`](compose.traefik.yaml) for Traefik. Docker downloads the server from
`ghcr.io/alaydriem/folium/server`, for x86-64 and arm64. Then **pick one: [nginx](#nginx),
[Traefik](#traefik) or [Caddy](#caddy).** After that, run the [two-minute test](#test-it).

To stay on one version, change `latest` in the `image:` line to its number, for example `1.2.0`.

To build the server yourself, get the Folium source code, go into its `server` folder, and add
`--build` to each `docker compose up -d` below.

## nginx

nginx runs on the computer itself, the server in Docker.

1. Start the server: `docker compose up -d`
2. Put this into `/etc/nginx/conf.d/folium.conf`. First only the first `server` block, so
   that nginx can start without a certificate:

   ```nginx
   server {
       listen 80;
       listen [::]:80;
       server_name sync.example.org;
       return 301 https://$host$request_uri;
   }

   server {
       listen 443 ssl;
       listen [::]:443 ssl;
       server_name sync.example.org;

       ssl_certificate     /etc/letsencrypt/live/sync.example.org/fullchain.pem;
       ssl_certificate_key /etc/letsencrypt/live/sync.example.org/privkey.pem;

       # The log would hold the channel names.
       access_log off;

       # A slow caller is let go, and no request is larger than the server takes.
       client_header_timeout 10s;
       client_body_timeout   10s;
       client_max_body_size  8k;

       location / {
           proxy_pass http://127.0.0.1:8087;
           proxy_http_version 1.1;
           # A new connection to the server for each request. The server closes a quiet
           # one after 10 seconds, and a request on it would fail with "502".
           proxy_set_header Connection close;
           proxy_set_header Host $host;
           # The address of the caller, and nothing that the caller wrote.
           proxy_set_header X-Forwarded-For $remote_addr;
           # One connection stays open for hours and gets a line every 30 seconds.
           proxy_buffering    off;
           proxy_read_timeout 90s;
           gzip off;
       }
   }
   ```

3. Get the certificate, then add the second block:
   `sudo certbot certonly --nginx -d sync.example.org --deploy-hook "systemctl reload nginx"`.
   With a certificate of your own, put its two files in the `ssl_` lines.
4. Each open device holds two connections for hours. nginx allows only 512 for each worker
   out of the box. In `/etc/nginx/nginx.conf`, set these (change the lines that are there):

   ```nginx
   worker_rlimit_nofile 8192;
   events {
       worker_connections 4096;
   }
   ```

5. `sudo nginx -t && sudo systemctl reload nginx`

Never leave out the `X-Forwarded-For` line. Without it, nginx passes on what the caller
wrote, so a caller can pretend to be anybody.

**With a content network in front** (a service such as Cloudflare), nginx sees only that
service. Add these lines to the second `server` block, with the address ranges that your
service publishes:

```nginx
set_real_ip_from 203.0.113.0/24;
real_ip_header X-Forwarded-For;
real_ip_recursive on;
```

**nginx in a container.** `127.0.0.1` inside a container is that container, so the port line
of `compose.yaml` does not reach the server. Make a network with
`docker network create proxy`, add nginx to it, and change `compose.yaml`: remove the
`ports:` lines of the server and add

```yaml
    networks: [proxy]

# at the end of the file
networks:
  proxy:
    external: true
```

In the nginx file, replace the `proxy_pass` line with these three, so that nginx finds the
server again after an update:

```nginx
resolver 127.0.0.11 valid=10s;
set $folium http://folium-server:8087;
proxy_pass $folium;
```

## Traefik

Both run in Docker. The server publishes no port. `compose.traefik.yaml` holds all of it.

1. In `compose.traefik.yaml`, change `sync.example.org` and the email address.
2. Make a file named `.env` in this folder with the line `COMPOSE_FILE=compose.traefik.yaml`.
   All `docker compose` commands in this guide then use that file.
3. `docker compose up -d`

Traefik gets the certificate by itself and sends http on to https. Ports 80 and 443 must be
reachable from the internet. It writes no access log unless you add `--accesslog=true`: leave
that out, since the log would hold the channel names. Do not add the `compress` or
`buffering` middlewares to this router: they can hold lines back. The server refuses a
request over 8 KB by itself.

The address of the caller is right as it is: Traefik drops what a caller writes and adds the
real address.

**With a content network in front**, add these to the `command:` of Traefik, with the address
ranges that your service publishes. Then let only those ranges reach ports 80 and 443 (your
firewall). This needs a current version of Traefik.

```yaml
      - --entrypoints.websecure.forwardedheaders.trustedips=203.0.113.0/24
      - --entrypoints.websecure.forwardedheaders.notappendxforwardedfor=true
```

The second line matters: without it Traefik adds the address of the content network at the
end, and all callers count as one.

**You have a Traefik already.** Take the `folium-server` part, put it on the network of your
Traefik (`networks:`, as in "nginx in a container" above), and use the names of your entry
point and certificate resolver. Do not copy `--serverstransport...` if other services need
their connections kept. Instead, in a file that your Traefik reads with its file provider:

```yaml
http:
  serversTransports:
    folium:
      forwardingTimeouts:
        idleConnTimeout: "5s"
```

and add the label `traefik.http.services.folium.loadbalancer.serverstransport=folium@file`.
If your Traefik writes an access log, add the label
`traefik.http.routers.folium.observability.accesslogs=false`.

## Caddy

1. Start the server: `docker compose up -d`
2. Install Caddy and give it this `Caddyfile`:

   ```
   {
       servers {
           timeouts {
               read_header 10s
           }
       }
   }

   sync.example.org {
       reverse_proxy 127.0.0.1:8087 {
           transport http {
               keepalive 5s
           }
       }
   }
   ```

   Caddy gets the certificate by itself. `read_header` ends a caller that is too slow.
   `keepalive` makes Caddy let go of a quiet connection before the server does.

A Caddy in a container needs the same network change as "nginx in a container" above, and
`folium-server:8087` in place of `127.0.0.1:8087`.

## Whichever you pick

Never publish the port to the internet without the proxy: leave `127.0.0.1:` in the port line
of `compose.yaml`. Over plain http the key of a device can be read on the way, and the server
believes the address that a caller writes.

For a test in a home network with no proxy, set `FOLIUM_SERVER_BEHIND_PROXY` to `"0"` and
change the port line to `"8087:8087"`. Do this only on a computer that the internet cannot
reach. Without a proxy, somebody behind the same internet address as you can keep your new
connections out.

### A content network in front of Caddy

With a service such as a content network in front, Caddy sees only that service, and all
callers count as one. Tell Caddy which addresses to trust, and to pass on the address of the
caller. Use the address ranges that your service publishes in place of the example.
`trusted_proxies_strict` stops a caller from choosing the address that counts.

```
{
    servers {
        trusted_proxies static 203.0.113.0/24
        trusted_proxies_strict
        timeouts {
            read_header 10s
        }
    }
}

sync.example.org {
    reverse_proxy 127.0.0.1:8087 {
        header_up X-Forwarded-For {client_ip}
        transport http {
            keepalive 5s
        }
    }
}
```

## Test it

Do this once, from another computer, with `bash` and `curl`.

**The open connection stays open.** Make an invite code (see "Let a person in"), then:

```bash
curl -s -d '{"code":"XXXX-XXXX-XXXX"}' https://sync.example.org/join
```

It prints a key. Put it in place of `KEY`:

```bash
curl -sN --max-time 150 -H "Authorization: Bearer KEY" -d '{"channels":[]}' \
  https://sync.example.org/listen | while read -r line; do echo "$(date +%T) $line"; done
```

Right: a dot at once, then one every 30 seconds, each at its own time, until the command
ends after two and a half minutes. Wrong: it ends early, or nothing shows until the end.
Then take the test device off again:

```bash
curl -s -X DELETE -H "Authorization: Bearer KEY" https://sync.example.org/me
```

**A caller cannot choose its address.** This sends 11 wrong codes, each with another false
address. It closes joining for your own address for 15 minutes.

```bash
for i in 1 2 3 4 5 6 7 8 9 10 11; do
  curl -s -o /dev/null -w "%{http_code} " -H "X-Forwarded-For: 198.51.100.$i" \
    -d '{"code":"x"}' https://sync.example.org/join
done; echo
```

Right: ten times `403`, then `429`. Wrong: eleven times `403`, which means the server
believes the caller.

Then, within 15 minutes, run this from another internet connection (a phone on mobile data):

```bash
curl -s -o /dev/null -w "%{http_code}\n" -d '{"code":"x"}' https://sync.example.org/join
```

Right: `403`. Wrong: `429`, which means all callers count as one, and one wrong guesser
closes the door for all. Docker can do this for callers that use IPv6, when the proxy runs
in a container: then give your name an IPv4 address only.

## Let a person in

```
docker compose exec folium-server folium-server invite
```

It shows a person number and an invite code. Note which number you gave to whom: the server
holds no names. The code works once, for 24 hours.

The person opens Folium, goes to Settings, enters `https://sync.example.org` and the code, and
selects "Join". For one more device they select "Add a device" on a device that is in.

## See who is in, and take a person off

```
docker compose exec folium-server folium-server people
docker compose exec folium-server folium-server remove 3
```

All devices of that person are out within seconds.

A single device cannot be taken off from here. When a device is lost, remove the person and
invite them again: the lost device still has its key until you do.

A person can have up to 10 devices. They can show a device code to somebody else, who then
counts as one of their devices. Removing the person removes those too.

## What the server holds and what you can see

- On disk: a number for each person, the date and time of the invite, and scrambled forms
  (hashes) of keys and open codes.
- While it runs: internet addresses, channel names (long random-looking numbers, one for each
  repo) and the times of rings.
- Never: names of repos, notes or files, note text, or your git password.

Your proxy may keep a log of its own, with addresses, channel names and times.

## What it does not protect against

- A flood of requests from the internet. A firewall or a proxy service in front helps. A
  person you let in can also make the server busy with many requests.
- A person you let in can ring a channel that they know, so that others look at their repo
  once more, and can see when it rings. They cannot read or change notes that way.
- A person you let in can ring at most 10 times in a minute. More rings wait their turn.
- Two people you let in, who both want to and write their own program, can pass a little
  information to each other by the choice of channels and the moment of a ring. The server
  limits how much, but cannot stop it. Invite only people you trust.
- Somebody who controls this computer can see all of the above and can stop the server.

If the server is down, Folium goes on with its regular looks.

## Update

```
docker compose pull
docker compose up -d
```

People stay. With Traefik this also updates Traefik.

If you build the server yourself, get the new source code, then run
`docker compose build --pull` and `docker compose up -d`. `--pull` also gets the newest base
system with its security fixes. If you have changed `compose.yaml`, keep your change when you
get the new code.
