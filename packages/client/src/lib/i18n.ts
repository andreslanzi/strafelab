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
      matchmaking: 'Quick Play',
      lobbies: 'Lobbies',
      login: 'Login con Steam',
      logout: 'Salir',
    },

    // ── Hero ─────────────────────────────────────────────────────────────────
    hero: {
      badge: 'CS2 Competitive Platform — LATAM',
      headline: 'La plataforma competitiva de CS2.',
      sub: 'Lobbies competitivos, draft en vivo y torneos con premios reales. Jugadores verificados con FACEIT, resultados automáticos.',
      cta_play: 'Buscar lobby →',
      cta_tournaments: 'Ver torneos',
      cta_steam: 'Entrar ahora con Steam',
      trust_1: 'Premios reales en cada partida.',
      trust_2: 'Solo jugadores verificados con FACEIT.',
      trust_3: 'Resultados sincronizados automáticamente.',
    },

    // ── Matchmaking ───────────────────────────────────────────────────────────
    mm: {
      label: 'Matchmaking',
      title: 'Lobbies competitivos.',
      sub: 'Unite a un Quick Play (1,000 coins) o creá tu propio lobby con el fee, nivel y formato que quieras. El sistema balancea equipos por ELO para que cada partida sea justa.',
      mode_1v1_title: '1v1 Duelo',
      mode_1v1_desc: 'Mano a mano. Emparejado por rango de FACEIT. Ganador cobra el 100%.',
      mode_5v5_title: '5v5 Mix',
      mode_5v5_desc: 'Entrás solo, el sistema arma 2 equipos de 5 balanceados por ELO.',
      mode_5v5_badge: 'Más popular',
      mode_pre_title: 'TEAM PCW',
      mode_pre_desc: 'Traé tu equipo de FACEIT, fijá el fee y desafiá a otro equipo. BO1, BO3 o BO5.',
      lobby_hint: 'Quick Play: 1,000 coins fijo, siempre disponible, 1v1 y 5v5. O creá tu lobby custom con el fee que quieras — hasta 20,000 coins.',
      entry_label: 'Quick Play',
      entry_value: '1,000 coins',
      prize_label: 'Lobby Custom',
      prize_value: 'hasta 20,000',
      tiers_title: 'Rangos para 1v1 y 5v5',
      tier_low: 'Nivel 1–4',
      tier_low_label: 'Principiante',
      tier_mid: 'Nivel 5–7',
      tier_mid_label: 'Intermedio',
      tier_high: 'Nivel 8–10',
      tier_high_label: 'Avanzado',
      tier_note: 'Los jugadores se emparejan dentro de su propio rango para garantizar partidas justas.',
      cta: 'Ir a lobbies →',
    },

    // ── Draft ─────────────────────────────────────────────────────────────────
    draft: {
      label: 'Draft',
      title: 'Draft en vivo.\nEstrategia real.',
      sub: 'Capitanes eligen jugadores en tiempo real. Cada pick muestra el rol del jugador — IGL, AWPer, Entry, Support, Lurker.',
      b1: 'Snake draft dinámico — el orden rota para mantener el balance',
      b2: 'Roles visibles en cada pick — el equipo rival ve qué armás',
      b3: 'Partidas más balanceadas y con composiciones estratégicas reales',
      cta: 'Ver cómo funciona →',
      preview_label: 'Draft en vivo',
      preview_live: 'En curso',
      preview_turn: 'Turno de',
    },

    // ── Prizes ───────────────────────────────────────────────────────────────
    prizes: {
      label: 'Premios',
      title: 'Jugás con stakes reales.',
      sub: 'Cada lobby tiene un pozo real. Ganás — cobras. Así de simple.',
      no_commission: 'Resultados importados automáticamente desde FACEIT',
      c1_title: 'Quick Play',
      c1_desc: 'Siempre disponible para 1v1 y 5v5. Entrás, jugás y el resultado se importa solo desde FACEIT.',
      c2_title: 'Lobby Custom',
      c2_desc: 'Vos fijás el fee por jugador (hasta 20.000 coins). El equipo ganador se lleva el pozo del lobby.',
      c3_title: 'TEAM PCW',
      c3_desc: 'Tu equipo de FACEIT (BO1, BO3 o BO5) vs otro. Fee libre acordado entre equipos. El ganador cobra el pozo.',
      cta: 'Ir a lobbies →',
    },

    // ── Tournaments ──────────────────────────────────────────────────────────
    tournaments: {
      label: 'Torneos',
      title: 'Competí en torneos organizados.',
      sub: 'Desde grupos hasta playoffs. Competí por el prize pool fijado por el organizador — con bracket, draft en vivo y resultados desde FACEIT.',
      f1_title: 'Draft o Premade (5v5)',
      f1_desc: 'Formato flexible — torneos con draft en vivo o para equipos premade de FACEIT.',
      f2_title: '1v1 Solo',
      f2_desc: 'Torneo individual de eliminación directa. Jugadores rankeados por ELO. El ganador se lleva el premio del torneo.',
      f3_title: 'Bracket visual completo',
      f3_desc: 'Eliminación directa con árbol SVG, conectores, byes y TBD para rondas futuras.',
      f4_title: 'Resultados desde FACEIT',
      f4_desc: 'Importá resultados directamente desde tu sala de FACEIT. BO1, BO3 y BO5.',
      cta: 'Ver torneos activos →',
    },

    // ── Profile ──────────────────────────────────────────────────────────────
    profile: {
      label: 'Perfil',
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
      r3: 'Quick Play cuesta 1,000 coins — lobbies custom pueden llegar hasta 20,000 coins (recargables con MercadoPago)',
    },

    // ── Closer ───────────────────────────────────────────────────────────────
    closer: {
      title_1: 'Dejá de jugar matches',
      title_2: 'sin sentido.',
      sub: 'Acá cada partida importa. Gratis o con stakes reales, vos decidís.',
      b1: 'Jugadores verificados con FACEIT',
      b2: 'Fee desde 1,000 coins — custom hasta 20,000',
      b3: 'Resultados automáticos desde FACEIT',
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
      matchmaking: 'Quick Play',
      lobbies: 'Lobbies',
      login: 'Login com Steam',
      logout: 'Sair',
    },

    hero: {
      badge: 'CS2 Plataforma Competitiva — LATAM',
      headline: 'A plataforma competitiva de CS2.',
      sub: 'Lobbies competitivos, draft ao vivo e torneios com prêmios reais. Jogadores verificados com FACEIT, resultados automáticos.',
      cta_play: 'Buscar lobby →',
      cta_tournaments: 'Ver torneios',
      cta_steam: 'Entrar agora com Steam',
      trust_1: 'Prêmios reais em cada partida.',
      trust_2: 'Só jogadores verificados com FACEIT.',
      trust_3: 'Resultados sincronizados automaticamente.',
    },

    mm: {
      label: 'Matchmaking',
      title: 'Lobbies competitivos.',
      sub: 'Entre em um Quick Play (1.000 coins) ou crie seu próprio lobby com a taxa, nível e formato que quiser. O sistema balanceia os times por ELO.',
      mode_1v1_title: '1v1 Duelo',
      mode_1v1_desc: 'Mano a mano. Pareado por faixa FACEIT: Nível 1-4, 5-7 ou 8-10. 1.000 coins ou taxa custom.',
      mode_5v5_title: '5v5 Mix',
      mode_5v5_desc: 'Você entra sozinho, o sistema monta 2 times de 5 balanceados por ELO.',
      mode_5v5_badge: 'Mais popular',
      mode_pre_title: 'TEAM PCW',
      mode_pre_desc: 'Traga seu time do FACEIT, defina a taxa e desafie outro time. BO1, BO3 ou BO5.',
      lobby_hint: 'Quick Play disponível 24hs para 1v1 e 5v5. Ou crie seu lobby com taxa, filtro de nível e formato personalizados.',
      entry_label: 'Entrada',
      entry_value: '1.000 coins',
      prize_label: 'Taxa máxima',
      prize_value: '20.000 coins',
      tiers_title: 'Faixas para 1v1 e 5v5',
      tier_low: 'Nível 1–4',
      tier_low_label: 'Iniciante',
      tier_mid: 'Nível 5–7',
      tier_mid_label: 'Intermediário',
      tier_high: 'Nível 8–10',
      tier_high_label: 'Avançado',
      tier_note: 'Jogadores são pareados dentro da sua própria faixa para garantir partidas justas.',
      cta: 'Ir para lobbies →',
    },

    draft: {
      label: 'Draft',
      title: 'Draft ao vivo.\nEstratégia real.',
      sub: 'Capitães escolhem jogadores em tempo real. Cada pick exibe o papel do jogador — IGL, AWPer, Entry, Support, Lurker.',
      b1: 'Snake draft dinâmico — a ordem rotaciona para manter o equilíbrio',
      b2: 'Papéis visíveis em cada pick — o time rival vê o que você está montando',
      b3: 'Partidas mais balanceadas e com composições estratégicas reais',
      cta: 'Ver como funciona →',
      preview_label: 'Draft ao vivo',
      preview_live: 'Em andamento',
      preview_turn: 'Vez de',
    },

    prizes: {
      label: 'Prêmios',
      title: 'Jogue com stakes reais.',
      sub: 'Cada lobby tem um prêmio real. Ganhou — recebeu. Simples assim.',
      no_commission: 'Resultados importados automaticamente do FACEIT',
      c1_title: 'Quick Play',
      c1_desc: 'Sempre disponível para 1v1 e 5v5. Entre, jogue e o resultado é importado automaticamente do FACEIT.',
      c2_title: 'Lobby Custom',
      c2_desc: 'Você define a taxa por jogador (até 20.000 coins). O time vencedor leva o prêmio do lobby.',
      c3_title: 'TEAM PCW',
      c3_desc: 'Seu time do FACEIT (BO1, BO3 ou BO5) vs outro. Taxa livre combinada entre os times. O vencedor leva o prêmio.',
      cta: 'Ir para lobbies →',
    },

    tournaments: {
      label: 'Torneios',
      title: 'Compita em torneios organizados.',
      sub: 'Da fase de grupos até os playoffs. Compita pelo prize pool definido pelo organizador — com bracket, draft ao vivo e resultados do FACEIT.',
      f1_title: 'Draft ou Premade (5v5)',
      f1_desc: 'Formato flexível — torneios com draft ao vivo ou para times prontos do FACEIT.',
      f2_title: '1v1 Solo',
      f2_desc: 'Torneio individual de eliminação direta. Jogadores ranqueados por ELO. O vencedor leva o prêmio do torneio.',
      f3_title: 'Bracket visual completo',
      f3_desc: 'Eliminação direta com árvore SVG, conectores, byes e TBD para rodadas futuras.',
      f4_title: 'Resultados do FACEIT',
      f4_desc: 'Importe resultados diretamente da sua sala do FACEIT. BO1, BO3 e BO5.',
      cta: 'Ver torneios ativos →',
    },

    profile: {
      label: 'Perfil',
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
      r3: 'Quick Play custa 1.000 coins — lobbies custom podem chegar a 20.000 coins (recarregáveis com MercadoPago)',
    },

    closer: {
      title_1: 'Pare de jogar partidas',
      title_2: 'sem sentido.',
      sub: 'Aqui cada partida importa. Gratuito ou com stakes reais, você decide.',
      b1: 'Jogadores verificados com FACEIT',
      b2: 'Taxa a partir de 1.000 coins — custom até 20.000',
      b3: 'Resultados automáticos do FACEIT',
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
      matchmaking: 'Quick Play',
      lobbies: 'Lobbies',
      login: 'Login with Steam',
      logout: 'Sign out',
    },

    hero: {
      badge: 'CS2 Competitive Platform — LATAM',
      headline: 'The competitive CS2 platform.',
      sub: 'Competitive lobbies, live draft and tournaments with real prizes. Verified FACEIT players, results synced automatically.',
      cta_play: 'Find a lobby →',
      cta_tournaments: 'View tournaments',
      cta_steam: 'Enter now with Steam',
      trust_1: 'Real prizes in every match.',
      trust_2: 'Verified FACEIT players only.',
      trust_3: 'Results synced automatically.',
    },

    mm: {
      label: 'Matchmaking',
      title: 'Competitive lobbies.',
      sub: 'Join a Quick Play (1,000 coins) or create your own lobby with the fee, level filter and format you want. The system balances teams by ELO.',
      mode_1v1_title: '1v1 Duel',
      mode_1v1_desc: 'Head-to-head. Matched by FACEIT range: Level 1-4, 5-7 or 8-10. 1,000 coins or custom fee.',
      mode_5v5_title: '5v5 Mix',
      mode_5v5_desc: 'Solo queue — the system builds 2 ELO-balanced teams of 5.',
      mode_5v5_badge: 'Most popular',
      mode_pre_title: 'TEAM PCW',
      mode_pre_desc: 'Bring your FACEIT team, set the fee and challenge another team. BO1, BO3 or BO5.',
      lobby_hint: 'Quick Play available 24/7 for 1v1 and 5v5. Or create your own lobby with a custom fee, level filter and format.',
      entry_label: 'Entry',
      entry_value: '1,000 coins',
      prize_label: 'Max fee',
      prize_value: '20,000 coins',
      tiers_title: 'Skill tiers for 1v1 & 5v5',
      tier_low: 'Level 1–4',
      tier_low_label: 'Beginner',
      tier_mid: 'Level 5–7',
      tier_mid_label: 'Intermediate',
      tier_high: 'Level 8–10',
      tier_high_label: 'Advanced',
      tier_note: 'Players are matched within their own tier for fair games every time.',
      cta: 'Go to lobbies →',
    },

    draft: {
      label: 'Draft',
      title: 'Live draft.\nReal strategy.',
      sub: 'Captains pick players in real time. Each pick shows the player\'s role — IGL, AWPer, Entry, Support, Lurker.',
      b1: 'Dynamic snake draft — order rotates to keep balance',
      b2: 'Role visible on every pick — the opposing team sees what you\'re building',
      b3: 'Better-balanced matches with real strategic compositions',
      cta: 'See how it works →',
      preview_label: 'Live draft',
      preview_live: 'In progress',
      preview_turn: "It's",
    },

    prizes: {
      label: 'Prizes',
      title: 'Play with real stakes.',
      sub: 'Every lobby has a real prize pool. Win and get paid. That simple.',
      no_commission: 'Results imported automatically from FACEIT',
      c1_title: 'Quick Play',
      c1_desc: 'Always-available lobby for 1v1 and 5v5. Jump in, play, and your result is pulled from FACEIT automatically.',
      c2_title: 'Custom Lobby',
      c2_desc: 'You set the fee per player (up to 20,000 coins). The winning team takes the lobby prize pool.',
      c3_title: 'TEAM PCW',
      c3_desc: 'Your FACEIT team (BO1, BO3 or BO5) vs another. Open fee agreed between teams. Winner takes the prize pool.',
      cta: 'Go to lobbies →',
    },

    tournaments: {
      label: 'Tournaments',
      title: 'Compete in organized tournaments.',
      sub: 'From group stages to playoffs. Compete for the organizer-set prize pool — with bracket, live draft and FACEIT results.',
      f1_title: 'Draft or Premade (5v5)',
      f1_desc: 'Flexible format — tournaments with live draft or for pre-made FACEIT teams.',
      f2_title: '1v1 Solo',
      f2_desc: 'Individual single-elimination tournament. Players seeded by ELO. The winner takes the tournament prize.',
      f3_title: 'Full visual bracket',
      f3_desc: 'Single elimination with SVG tree, connectors, byes and TBD for future rounds.',
      f4_title: 'Results from FACEIT',
      f4_desc: 'Import results directly from your FACEIT room. BO1, BO3 and BO5.',
      cta: 'View active tournaments →',
    },

    profile: {
      label: 'Profile',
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
      r3: 'Quick Play costs 1,000 coins — custom lobbies can go up to 20,000 coins (rechargeable with MercadoPago)',
    },

    closer: {
      title_1: 'Stop playing matches',
      title_2: 'that mean nothing.',
      sub: 'Here every match matters. Free or with real stakes — you decide.',
      b1: 'Verified FACEIT players',
      b2: 'Fee from 1,000 coins — custom up to 20,000',
      b3: 'Results synced automatically from FACEIT',
      cta: 'Find a lobby →',
      cta_steam: 'Enter now with Steam',
      tagline: 'Play when you want, win when you can.',
    },
  },
}

export type Translations = typeof t.es
export { t as translations }
