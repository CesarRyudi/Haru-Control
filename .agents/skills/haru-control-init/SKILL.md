---
name: haru-control-init
description: Inicializa o contexto do projeto Haru Control. Verifica o git status, faz checkout/pull se necessário, lê o HARU_CONTROL_INDEX.md e resume onde o desenvolvimento parou.
---

# Haru Control Initialization Skill

Esta skill automatiza o processo de preparação para iniciar uma conversa de desenvolvimento no projeto **Haru Control**.
Execute as instruções abaixo quando o usuário invocar esta skill ou pedir para inicializar/retomar o projeto:

## Instruções Passo a Passo

1. **Verificar Status e Atualizar Repositório:**
   - Execute o comando `git status` no diretório raiz do projeto para verificar a situação atual.
   - Com base na saída do `git status`:
     - Se o branch atual não for o principal (`main` ou `master`) e a working tree estiver limpa, execute `git checkout main` (ou `master`).
     - Se houver mudanças não salvas que impeçam o checkout, avise o usuário e pergunte como proceder antes de continuar.
     - Uma vez no branch principal (ou se já estiver nele), execute `git pull` para garantir que as atualizações mais recentes do remoto sejam baixadas.

2. **Ler o Contexto Principal:**
   - Leia `HARU_CONTROL_INDEX.md` na raiz do projeto (e `AGENTS.md` se ainda não estiver carregado).
   - Se `.tk/` (via `agent-context`) estiver presente, leia também `.tk/repo-profile.md` e `.tk/REPO_MEMORY.md`.
   - Consulte `docs/PROJECT_CONTEXT.md` se precisar aprofundar na arquitetura e no glossário de domínio.

3. **Verificar as Últimas Alterações & Estado Atual:**
   - Leia o final de `docs/HISTORY.md` (último log da fase ativa) e `docs/TASKS.md` (bugs prioritários e tarefas em aberto).
   - Execute `git log -n 5 --oneline` no diretório do projeto para verificar as últimas alterações registradas.

4. **Gerar um Resumo Executivo para o Usuário:**
   - Apresente ao usuário um **resumo conciso** de:
     1. **Onde o projeto parou:** Qual é a fase atual, se há bugs prioritários abertos em `docs/TASKS.md` ou qual tarefa está em andamento `[/]`.
     2. **Últimas alterações:** O que foi feito na última sessão (baseado em `docs/HISTORY.md` e git log).
     3. **Próximo passo sugerido:** Qual é a ação imediata recomendada para esta sessão.
