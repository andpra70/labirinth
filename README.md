# Dedalo (Labirinth)

Generatore di labirinti 2D e 3D con esportazione SVG, PNG, STL e OBJ.

## Sviluppo locale

```sh
bun install --frozen-lockfile
bun run dev
```

La build di produzione si genera con `bun run build`.

## Deploy sul front-controller

Il container serve la build statica tramite Nginx sulla porta `8080` (configurabile con `HOST_PORT`). Il front-controller pubblica il servizio nel context path assegnato; la build Vite usa URL relativi per gli asset e Nginx inoltra i percorsi SPA a `index.html`.

Per buildare e pubblicare l'immagine su Docker Hub, poi chiedere al front-controller remoto di aggiornare il servizio:

```sh
./deploy.sh
```

Variabili configurabili:

- `REGISTRY` (default `docker.io/andpra70`)
- `IMAGE_NAME` (default `labirinth`)
- `TAG` (default `latest`)
- `SERVICE_NAME` (default `labirinth`, nome registrato nel front-controller)
- `DEPLOY_HOST` (default `server`, alias SSH del server)
- `REMOTE_FRONT_CONTROLLER` (default `/home/andrea/podmans/front-controller`)

Per il solo aggiornamento remoto, dopo aver pubblicato l'immagine:

```sh
./deploy-server.sh [nome-servizio]
```

`docker-compose.yml` documenta la configurazione del container usata dal front-controller. L'immagine runtime non richiede chiavi API né variabili applicative.
