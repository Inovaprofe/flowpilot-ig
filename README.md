# FlowPilot v2 — bot no Telegram + painel visual (Supabase)

Dois componentes:

- **panel.html** — o painel visual que roda **no seu computador**. Você monta as
  automações arrastando/editando e salva no banco. Não precisa ficar no ar.
- **bot.js** — o bot que roda **na nuvem 24h**. Lê a configuração do banco e aplica
  sozinho a cada poucos segundos. Você edita no painel → o bot muda, sem novo deploy.

O banco (Supabase) já foi criado e está pronto, com a tabela `bot_config` e uma
configuração de exemplo.

---

## Parte A — Painel (no seu computador)

1. Abra o arquivo **panel.html** no navegador (dois cliques).
2. No topo, confirme a **Project URL** (já vem preenchida) e cole a **service_role key**.
   - Onde pegar: Supabase → projeto **flowpilot-bot** → **Project Settings → API** →
     copie a chave **service_role** (a secreta).
   - Essa chave fica salva só no seu navegador, nesta máquina. **Nunca publique.**
3. Clique em **Conectar e carregar**. Pronto: edite boas-vindas, palavras-chave e
   botões, e clique em **Salvar no banco**.

## Parte B — Bot na nuvem (Render, grátis)

1. **Token**: no Telegram, fale com o **@BotFather**, mande `/newbot`, escolha nome e
   usuário. Guarde o token.
2. **Suba o código no GitHub**: crie um repositório e envie `bot.js`, `package.json`
   (não precisa enviar o `panel.html`). Pelo site do GitHub: **Add file → Upload files**.
3. **Render**: em render.com → **New → Web Service** apontando para o repositório.
   - Start Command: `npm start`
   - Em **Environment**, adicione:
     - `BOT_TOKEN` = token do BotFather
     - `SUPABASE_URL` = `https://xldknrilmahellcflbsu.supabase.co`
     - `SUPABASE_ANON_KEY` = a chave **anon** (Project Settings → API → chave `anon`/`public`)
   - Create Web Service.
4. **Manter acordado** (free dorme sem tráfego): crie um monitor grátis no
   **uptimerobot.com** apontando para a URL do seu serviço + `/health`, a cada 5 min.

> Prefere sem gambiarra? O plano Hobby (~US$ 5/mês) no Render ou Railway fica no ar
> direto, sem precisar do UptimeRobot.

## Testar

Abra `t.me/seu_usuario_bot`, mande `/start` e depois `PREÇO`. Edite algo no painel,
salve, e em ~15s o bot já responde com o novo texto.

---

## Chaves do Supabase — qual usar onde

- **anon** (pública): vai no **bot** (`SUPABASE_ANON_KEY`). Só lê a config e grava eventos.
- **service_role** (secreta): vai **só no painel**, no seu computador. Dá acesso total —
  nunca coloque em site, repositório ou no bot.

## Tabelas

- `bot_config` — 1 linha (`id = main`) com `welcome`, `fallback` e `keywords`.
- `bot_events` — histórico de interações (para métricas futuras).

---

## Parte C — Instagram (ig-server.js)

O arquivo `ig-server.js` é o servidor de webhook do Instagram. Ele usa o **mesmo
painel e o mesmo banco**: as palavras-chave que você edita valem para DM e para
comentários. Para automatizar a **sua própria** conta, usando "Instagram API with
Instagram Login", **não é necessária Página do Facebook nem App Review**.

### Pré-requisito
- Conta **Profissional** no Instagram (Comercial ou Criador). Converta no app:
  Configurações → Conta → Mudar para conta profissional.

### Passos na Meta (parte que é sua)
1. Crie conta em **developers.facebook.com** e crie um **app**.
2. Adicione o caso de uso de Instagram e escolha **"API setup with Instagram Login"**.
   As permissões `instagram_business_basic` e `instagram_business_manage_messages` já
   entram por padrão. Para automação de comentários, adicione também
   `instagram_manage_comments`.
3. Em "Set up Instagram business login", informe a **Redirect URL** e gere o
   **token de acesso** da sua conta (botão "Add account").
4. Anote: o **token de acesso** (IG_ACCESS_TOKEN) e o **App secret**
   (App Settings → Basic → IG_APP_SECRET).

### Subir o servidor (Render)
1. No mesmo repositório, use o Start Command: `node ig-server.js`
   (ou crie um segundo serviço no Render só para o Instagram).
2. Variáveis de ambiente:
   - `IG_VERIFY_TOKEN` = uma senha que você inventa (vai repetir na Meta)
   - `IG_ACCESS_TOKEN` = token da sua conta
   - `IG_APP_SECRET` = app secret
   - `SUPABASE_URL` = `https://xldknrilmahellcflbsu.supabase.co`
   - `SUPABASE_ANON_KEY` = a chave anon
3. Copie a URL pública do serviço (ex.: `https://seu-app.onrender.com`).

### Ligar o webhook na Meta
1. No app, em **Webhooks**, configure o Instagram:
   - Callback URL: `https://seu-app.onrender.com/webhook`
   - Verify Token: o mesmo valor de `IG_VERIFY_TOKEN`
2. Assine os campos: `messages` (DMs) e `comments` (comentários).
3. A Meta chama sua URL para verificar — o servidor responde sozinho. Pronto.

### Testar
Mande uma DM para sua conta com uma palavra-chave (ex.: PREÇO) de outro perfil, ou
comente a palavra num post. O servidor responde o DM / manda o direct a partir do
comentário. Editou algo no painel? Em ~15s já vale.

> Regras da Meta: fora da janela de 24h após a pessoa falar com você, há limites sobre
> o que pode ser enviado. Isso vale para qualquer ferramenta, não é limite do código.
