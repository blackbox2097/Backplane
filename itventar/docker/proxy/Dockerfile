# Interni proxy: po imenu iz zahteva bira kontejner firme (nginx.conf pravi itventar-ctl)
FROM ubuntu:24.04
RUN apt-get update -qq && apt-get upgrade -y -qq && apt-get install -y -qq --no-install-recommends nginx-light && rm -rf /var/lib/apt/lists/* \
 && ln -sf /dev/stdout /var/log/nginx/access.log && ln -sf /dev/stderr /var/log/nginx/error.log
COPY nedostupno.html /srv/nedostupno.html
EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
