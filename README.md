# 🎵 Music Streaming API  
API REST completa para registro de usuários, autenticação JWT, upload de músicas, listagem, busca e **streaming com suporte a Range**, permitindo reprodução em players HTML5.

## 🚀 Tecnologias Utilizadas
- **Node.js + Express**
- **SQLite (Better-SQLite3)**
- **JWT para autenticação**
- **bcryptjs para hash de senhas**
- **Multer para upload de arquivos**
- **Helmet + CORS + Rate Limit**
- **Streaming com fs.createReadStream()**

---

## 📦 Instalação

### 1. Clonar o repositório
```bash
git clone https://github.com/seuusuario/music-streaming.git
cd music-streaming
```

### 2. Instalar dependências
```bash
npm install
```

### 3. Criar arquivo `.env`
```ini
PORT=3000
JWT_SECRET=minha-chave-secreta
UPLOAD_DIR=uploads
```

### 4. Iniciar o servidor
```bash
npm run start
```

Se tudo estiver OK, você verá:

```
Server listening on port 3000
```

---

## 🗄️ Banco de dados

O projeto utiliza **SQLite** com inicialização automática.

### Tabelas criadas:
- **users** → autenticação  
- **tracks** → metadados das músicas enviadas  

O arquivo fica em `database.sqlite`.

---

## 🔐 Autenticação

A autenticação usa **Bearer Token (JWT)**.

### 📝 Registrar usuário
```bash
curl.exe -X POST http://localhost:3000/auth/register `
  -H "Content-Type: application/json" `
  -d '{\"username\":\"gabriel\",\"password\":\"123456\"}'
```

### 🔑 Login
```bash
curl.exe -X POST http://localhost:3000/auth/login `
  -H "Content-Type: application/json" `
  -d '{\"username\":\"gabriel\",\"password\":\"123456\"}'
```

Retorna:
```json
{
  "user": { "id": 1, "username": "gabriel" },
  "token": "eyJhbGciOiJIUzI1NiIsInR..."
}
```

Guarde o token.

---

## 🎧 Upload de Música

Necessário enviar **Token JWT** e um arquivo MP3/WAV/OGG.

### Exemplo (PowerShell)

```bash
$token = "COLE_SEU_TOKEN_AQUI"

curl.exe -X POST "http://localhost:3000/tracks" `
  -H "Authorization: Bearer $token" `
  -F "file=@C:\caminho\musica.mp3" `
  -F "title=Minha Música" `
  -F "artist=Gabriel" `
  -F "album=Projeto"
```

Resposta:
```json
{
  "track": {
    "id": 1,
    "title": "Minha Música",
    "artist": "Gabriel",
    "album": "Projeto",
    "filename": "1700000000-musica.mp3",
    "mime": "audio/mpeg",
    "size": 3200000
  }
}
```

---

## 🔍 Listar / Buscar Músicas

### Listar todas
```bash
curl.exe http://localhost:3000/tracks
```

### Buscar por título ou artista
```bash
curl.exe "http://localhost:3000/tracks?q=Gabriel"
```

---

## 🎶 Streaming de Música (Range)

Endpoint compatível com players HTML5:

```bash
http://localhost:3000/tracks/:id/stream
```

Exemplo:
```bash
curl.exe http://localhost:3000/tracks/1/stream --output musica.mp3
```

O streaming aceita:
```
Range: bytes=0-1023
```
e retorna `206 Partial Content`.

---

## 🗑️ Deletar Música

Apenas o **uploader** pode deletar.

```bash
curl.exe -X DELETE "http://localhost:3000/tracks/1" `
  -H "Authorization: Bearer $token"
```

---

## 🧪 Testar Streaming no Navegador

Abra no browser:

```
http://localhost:3000/tracks/1/stream
```

Ou use um player HTML:

```html
<audio controls src="http://localhost:3000/tracks/1/stream"></audio>
```

---

## 📁 Estrutura do Projeto

```
music-streaming/
│ server.js
│ db.js
│ package.json
│ .env
│ database.sqlite
└── uploads/
```