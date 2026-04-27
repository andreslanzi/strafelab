export type Locale = 'es' | 'pt' | 'en'

export const LOCALES: { code: Locale; flagCode: string; label: string }[] = [
  { code: 'es', flagCode: 'ar', label: 'Español' },
  { code: 'pt', flagCode: 'br', label: 'Português' },
  { code: 'en', flagCode: 'us', label: 'English' },
]

const t = {
  // ────────────────────────────────────────────────────────────────────────────
  // ESPAÑOL
  // ────────────────────────────────────────────────────────────────────────────
  es: {
    // ── Nav ──────────────────────────────────────────────────────────────────
    nav: {
      tournaments: 'Torneos',
      matchmaking: 'Matchmaking',
      login: 'Login con Steam',
      logout: 'Salir',
    },

    // ── Hero ─────────────────────────────────────────────────────────────────
    hero: {
      badge: 'CS2 Competitive Platform — LATAM',
      headline: 'La plataforma competitiva de CS2.',
      sub: 'Lobbies personalizados, partidas gratis o con fee de entrada, draft en vivo y torneos con premios reales. Para jugadores en serio.',
      cta_play: 'Buscar lobby →',
      cta_tournaments: 'Ver torneos',
      cta_steam: 'Entrar ahora con Steam',
      trust_1: '✓ Lobbies gratis o con fee a tu elección.',
      trust_2: '✓ Solo jugadores verificados con FACEIT.',
      trust_3: '✓ Resultados sincronizados automáticamente.',
    },

    // ── Matchmaking ───────────────────────────────────────────────────────────
    mm: {
      label: '⚔️ Matchmaking',
      title: 'Lobbies competitivos.',
      sub: 'Unite a un Quick Play gratis o creá tu propio lobby con el fee, nivel y formato que quieras. El sistema balancea equipos por ELO para que cada partida sea justa.',
      mode_1v1_title: '1v1 Duelo',
      mode_1v1_desc: 'Mano a mano. Lobby gratis disponible siempre, o creá uno con fee custom.',
      mode_5v5_title: '5v5 Mix',
      mode_5v5_desc: 'Entrás solo, el sistema arma 2 equipos de 5 balanceados por ELO.',
      mode_5v5_badge: 'Más popular',
      mode_pre_title: 'TEAM PCW',
      mode_pre_desc: 'Traé tu equipo de FACEIT, fijá el fee y desafiá a otro equipo. BO1, BO3 o BO5.',
      lobby_hint: 'Quick Play disponible las 24hs para 1v1 y 5v5. O creá tu lobby con fee, filtro de nivel y formato a medida.',
      entry_label: 'Entrada',
      entry_value: 'Desde gratis',
      prize_label: 'Fee máximo',
      prize_value: '20.000 coins',
      cta: 'Ir al matchmaking →',
    },

    // ── Draft ─────────────────────────────────────────────────────────────────
    draft: {
      label: '🧠 Draft',
      title: 'Draft en vivo.\nEstrategia real.',
      sub: 'Capitanes eligen jugadores en tiempo real. Cada decisión importa antes de que empiece la partida.',
      b1: 'Snake draft dinámico — el orden rota para mantener el balance',
      b2: 'Roles visibles — IGL, AWPer, Entry, Support, Lurker',
      b3: 'Partidas más balanceadas desde el vamos',
      cta: 'Ver cómo funciona →',
      preview_label: 'Draft en vivo',
      preview_live: 'En curso',
      preview_turn: 'Turno de',
    },

    // ── Prizes ───────────────────────────────────────────────────────────────
    prizes: {
      label: '💰 Premios',
      title: 'Jugás. Ganás. Cobrás.',
      sub: 'El fee lo fijás vos. El equipo que gana se lleva todo el pozo.',
      c1_title: 'Quick Play',
      c1_value: 'Gratis',
      c1_desc: 'Sin fee de entrada. Lobby siempre disponible para 1v1 y 5v5. El ganador se lleva el pozo completo.',
      c2_title: 'Lobby Custom',
      c2_value: '500–20.000',
      c2_desc: 'Vos elegís el fee por equipo. El ganador se lleva todo el pozo. Mínimo 500, máximo 20.000 coins.',
      c3_title: 'TEAM PCW',
      c3_value: 'Fee libre',
      c3_desc: 'Tu equipo de FACEIT vs otro. BO1, BO3 o BO5. El premio lo recibe el creador del lobby o quien pague la entrada del equipo rival.',
      cta: 'Ver todos los modos →',
    },

    // ── Tournaments ──────────────────────────────────────────────────────────
    tournaments: {
      label: '🏆 Torneos',
      title: 'Competí en torneos organizados.',
      sub: 'Desde grupos hasta playoffs con bracket visual completo.',
      f1_title: 'Draft o Premade',
      f1_desc: 'Formato flexible — torneos con draft en vivo o para equipos armados.',
      f2_title: 'Tablas en tiempo real',
      f2_desc: 'Posiciones actualizadas automáticamente en fase de grupos.',
      f3_title: 'Bracket visual completo',
      f3_desc: 'Eliminación directa con árbol, conectores, byes y TBD para rondas futuras.',
      f4_title: 'Resultados desde FACEIT',
      f4_desc: 'Importá resultados directamente desde tu sala de FACEIT. BO1, BO3 y BO5.',
      cta: 'Ver torneos activos →',
    },

    // ── Profile ──────────────────────────────────────────────────────────────
    profile: {
      label: '📊 Perfil',
      title: 'Tu identidad competitiva.',
      sub: 'Mostrá tu nivel real con stats sincronizados de FACEIT.',
      s1_title: 'Stats de FACEIT',
      s1_i1: 'ELO, nivel y ranking regional',
      s1_i2: 'K/D, Win Rate, HS%, ADR',
      s1_i3: 'Entry rate, flash rate y más',
      s2_title: 'Roles visibles',
      s2_i1: 'IGL, AWPer, Entry',
      s2_i2: 'Support, Lurker',
      s2_i3: 'Visibles en partidas y torneos',
      s3_title: 'Medallas & Coins',
      s3_i1: 'Medallas por torneos',
      s3_i2: 'Coins recargables con MercadoPago',
      s3_i3: 'Historial de partidas y ganancias',
      cta: 'Ver mi perfil →',
    },

    // ── Requirements ─────────────────────────────────────────────────────────
    req: {
      title: 'Requisitos para jugar',
      r1: 'Cuenta FACEIT vinculada con 300+ partidas jugadas',
      r2: 'Cuenta Steam con más de 3 años de antigüedad',
      r3: 'Quick Play es gratis — lobbies con fee requieren coins (recargables con MercadoPago)',
    },

    // ── Closer ───────────────────────────────────────────────────────────────
    closer: {
      title_1: 'Dejá de jugar matches',
      title_2: 'sin sentido.',
      sub: 'Acá cada partida importa. Gratis o con stakes reales, vos decidís.',
      b1: 'Jugadores verificados',
      b2: 'Fee flexible — desde gratis',
      b3: 'Premio al ganador',
      cta: 'Buscar lobby →',
      cta_steam: 'Entrar ahora con Steam',
      tagline: 'Jugá cuando quieras, ganá cuando puedas.',
    },
  },

  // ────────────────────────────────────────────────────────────────────────────
  // PORTUGUÊS
  // ────────────────────────────────────────────────────────────────────────────
  pt: {
    nav: {
      tournaments: 'Torneios',
      matchmaking: 'Matchmaking',
      login: 'Login com Steam',
      logout: 'Sair',
    },

    hero: {
      badge: 'CS2 Plataforma Competitiva — LATAM',
      headline: 'A plataforma competitiva de CS2.',
      sub: 'Lobbies personalizados, partidas gratuitas ou com taxa de entrada, draft ao vivo e torneios com prêmios reais. Para jogadores sérios.',
      cta_play: 'Buscar lobby →',
      cta_tournaments: 'Ver torneios',
      cta_steam: 'Entrar agora com Steam',
      trust_1: '✓ Lobbies gratuitos ou com taxa à sua escolha.',
      trust_2: '✓ Só jogadores verificados com FACEIT.',
      trust_3: '✓ Resultados sincronizados automaticamente.',
    },

    mm: {
      label: '⚔️ Matchmaking',
      title: 'Lobbies competitivos.',
      sub: 'Entre em um Quick Play gratuito ou crie seu próprio lobby com a taxa, nível e formato que quiser. O sistema balanceia os times por ELO.',
      mode_1v1_title: '1v1 Duelo',
      mode_1v1_desc: 'Mano a mano. Lobby gratuito sempre disponível ou crie um com taxa custom.',
      mode_5v5_title: '5v5 Mix',
      mode_5v5_desc: 'Você entra sozinho, o sistema monta 2 times de 5 balanceados por ELO.',
      mode_5v5_badge: 'Mais popular',
      mode_pre_title: 'TEAM PCW',
      mode_pre_desc: 'Traga seu time do FACEIT, defina a taxa e desafie outro time. BO1, BO3 ou BO5.',
      lobby_hint: 'Quick Play disponível 24hs para 1v1 e 5v5. Ou crie seu lobby com taxa, filtro de nível e formato personalizados.',
      entry_label: 'Entrada',
      entry_value: 'A partir de gratuito',
      prize_label: 'Taxa máxima',
      prize_value: '20.000 coins',
      cta: 'Ir para o matchmaking →',
    },

    draft: {
      label: '🧠 Draft',
      title: 'Draft ao vivo.\nEstratégia real.',
      sub: 'Capitães escolhem jogadores em tempo real. Cada decisão importa antes da partida começar.',
      b1: 'Snake draft dinâmico — a ordem rotaciona para manter o equilíbrio',
      b2: 'Papéis visíveis — IGL, AWPer, Entry, Support, Lurker',
      b3: 'Partidas mais balanceadas desde o início',
      cta: 'Ver como funciona →',
      preview_label: 'Draft ao vivo',
      preview_live: 'Em andamento',
      preview_turn: 'Vez de',
    },

    prizes: {
      label: '💰 Prêmios',
      title: 'Você joga. Você ganha. Você recebe.',
      sub: 'A taxa é definida por você. O time vencedor leva tudo.',
      c1_title: 'Quick Play',
      c1_value: 'Gratuito',
      c1_desc: 'Sem taxa de entrada. Lobby sempre disponível para 1v1 e 5v5. O vencedor leva o prêmio completo.',
      c2_title: 'Lobby Custom',
      c2_value: '500–20.000',
      c2_desc: 'Você define a taxa por time. O vencedor leva tudo. Mínimo 500, máximo 20.000 coins.',
      c3_title: 'TEAM PCW',
      c3_value: 'Taxa livre',
      c3_desc: 'Seu time do FACEIT vs outro. BO1, BO3 ou BO5. O prêmio vai para o criador do lobby ou quem pagar a entrada do time rival.',
      cta: 'Ver todos os modos →',
    },

    tournaments: {
      label: '🏆 Torneios',
      title: 'Compita em torneios organizados.',
      sub: 'Da fase de grupos até os playoffs com bracket visual completo.',
      f1_title: 'Draft ou Premade',
      f1_desc: 'Formato flexível — torneios com draft ao vivo ou para times prontos.',
      f2_title: 'Tabelas em tempo real',
      f2_desc: 'Classificações atualizadas automaticamente na fase de grupos.',
      f3_title: 'Bracket visual completo',
      f3_desc: 'Eliminação direta com árvore, conectores, byes e TBD para rodadas futuras.',
      f4_title: 'Resultados do FACEIT',
      f4_desc: 'Importe resultados diretamente da sua sala do FACEIT. BO1, BO3 e BO5.',
      cta: 'Ver torneios ativos →',
    },

    profile: {
      label: '📊 Perfil',
      title: 'Sua identidade competitiva.',
      sub: 'Mostre seu nível real com estatísticas sincronizadas do FACEIT.',
      s1_title: 'Stats do FACEIT',
      s1_i1: 'ELO, nível e ranking regional',
      s1_i2: 'K/D, Win Rate, HS%, ADR',
      s1_i3: 'Entry rate, flash rate e mais',
      s2_title: 'Papéis visíveis',
      s2_i1: 'IGL, AWPer, Entry',
      s2_i2: 'Support, Lurker',
      s2_i3: 'Visíveis em partidas e torneios',
      s3_title: 'Medalhas & Coins',
      s3_i1: 'Medalhas por torneios',
      s3_i2: 'Coins recarregáveis',
      s3_i3: 'Histórico de partidas e ganhos',
      cta: 'Ver meu perfil →',
    },

    req: {
      title: 'Requisitos para jogar',
      r1: 'Conta FACEIT vinculada com 300+ partidas jogadas',
      r2: 'Conta Steam com mais de 3 anos de antiguidade',
      r3: 'Quick Play é gratuito — lobbies com taxa exigem coins (recarregáveis)',
    },

    closer: {
      title_1: 'Pare de jogar partidas',
      title_2: 'sem sentido.',
      sub: 'Aqui cada partida importa. Gratuito ou com stakes reais, você decide.',
      b1: 'Jogadores verificados',
      b2: 'Taxa flexível — a partir de gratuito',
      b3: 'Prêmio para o vencedor',
      cta: 'Buscar lobby →',
      cta_steam: 'Entrar agora com Steam',
      tagline: 'Jogue quando quiser, ganhe quando puder.',
    },
  },

  // ────────────────────────────────────────────────────────────────────────────
  // ENGLISH
  // ────────────────────────────────────────────────────────────────────────────
  en: {
    nav: {
      tournaments: 'Tournaments',
      matchmaking: 'Matchmaking',
      login: 'Login with Steam',
      logout: 'Sign out',
    },

    hero: {
      badge: 'CS2 Competitive Platform — LATAM',
      headline: 'The competitive CS2 platform.',
      sub: 'Custom lobbies, free or paid matches, live draft and tournaments with real prizes. For serious players.',
      cta_play: 'Find a lobby →',
      cta_tournaments: 'View tournaments',
      cta_steam: 'Enter now with Steam',
      trust_1: '✓ Free lobbies or custom entry fee — your choice.',
      trust_2: '✓ Verified FACEIT players only.',
      trust_3: '✓ Results synced automatically.',
    },

    mm: {
      label: '⚔️ Matchmaking',
      title: 'Competitive lobbies.',
      sub: 'Join a free Quick Play or create your own lobby with the fee, level filter and format you want. The system balances teams by ELO.',
      mode_1v1_title: '1v1 Duel',
      mode_1v1_desc: 'Head-to-head. Free lobby always available or create one with a custom fee.',
      mode_5v5_title: '5v5 Mix',
      mode_5v5_desc: 'Solo queue — the system builds 2 ELO-balanced teams of 5.',
      mode_5v5_badge: 'Most popular',
      mode_pre_title: 'TEAM PCW',
      mode_pre_desc: 'Bring your FACEIT team, set the fee and challenge another team. BO1, BO3 or BO5.',
      lobby_hint: 'Quick Play available 24/7 for 1v1 and 5v5. Or create your own lobby with a custom fee, level filter and format.',
      entry_label: 'Entry',
      entry_value: 'From free',
      prize_label: 'Max fee',
      prize_value: '20,000 coins',
      cta: 'Go to matchmaking →',
    },

    draft: {
      label: '🧠 Draft',
      title: 'Live draft.\nReal strategy.',
      sub: 'Captains pick players in real time. Every decision matters before the match starts.',
      b1: 'Dynamic snake draft — order rotates to keep balance',
      b2: 'Roles visible — IGL, AWPer, Entry, Support, Lurker',
      b3: 'Better-balanced matches from the start',
      cta: 'See how it works →',
      preview_label: 'Live draft',
      preview_live: 'In progress',
      preview_turn: "It's",
    },

    prizes: {
      label: '💰 Prizes',
      title: 'Play. Win. Collect.',
      sub: 'You set the fee. The winning team takes it all.',
      c1_title: 'Quick Play',
      c1_value: 'Free',
      c1_desc: 'No entry fee. Always-available lobby for 1v1 and 5v5. The winner takes the full prize pool.',
      c2_title: 'Custom Lobby',
      c2_value: '500–20,000',
      c2_desc: 'You pick the entry fee per team. Winner takes all. Min 500, max 20,000 coins.',
      c3_title: 'TEAM PCW',
      c3_value: 'Open fee',
      c3_desc: 'Your FACEIT team vs another. BO1, BO3 or BO5. Prize goes to the lobby creator or whoever pays the opposing team\'s entry.',
      cta: 'See all modes →',
    },

    tournaments: {
      label: '🏆 Tournaments',
      title: 'Compete in organized tournaments.',
      sub: 'From group stages to playoffs with a full visual bracket.',
      f1_title: 'Draft or Premade',
      f1_desc: 'Flexible format — tournaments with live draft or for pre-made teams.',
      f2_title: 'Real-time standings',
      f2_desc: 'Standings updated automatically during the group stage.',
      f3_title: 'Full visual bracket',
      f3_desc: 'Single elimination with tree, connectors, byes and TBD for future rounds.',
      f4_title: 'Results from FACEIT',
      f4_desc: 'Import results directly from your FACEIT room. BO1, BO3 and BO5.',
      cta: 'View active tournaments →',
    },

    profile: {
      label: '📊 Profile',
      title: 'Your competitive identity.',
      sub: 'Show your real level with stats synced from FACEIT.',
      s1_title: 'FACEIT Stats',
      s1_i1: 'ELO, level and regional ranking',
      s1_i2: 'K/D, Win Rate, HS%, ADR',
      s1_i3: 'Entry rate, flash rate and more',
      s2_title: 'Visible roles',
      s2_i1: 'IGL, AWPer, Entry',
      s2_i2: 'Support, Lurker',
      s2_i3: 'Visible in matches and tournaments',
      s3_title: 'Medals & Coins',
      s3_i1: 'Tournament medals',
      s3_i2: 'Rechargeable coins',
      s3_i3: 'Match history and earnings',
      cta: 'View my profile →',
    },

    req: {
      title: 'Requirements to play',
      r1: 'FACEIT account linked with 300+ matches played',
      r2: 'Steam account older than 3 years',
      r3: 'Quick Play is free — paid lobbies require coins (rechargeable)',
    },

    closer: {
      title_1: 'Stop playing matches',
      title_2: 'that mean nothing.',
      sub: 'Here every match matters. Free or with real stakes — you decide.',
      b1: 'Verified players',
      b2: 'Flexible fee — from free',
      b3: 'Winner takes all',
      cta: 'Find a lobby →',
      cta_steam: 'Enter now with Steam',
      tagline: 'Play when you want, win when you can.',
    },
  },
}

export type Translations = typeof t.es
export { t as translations }
