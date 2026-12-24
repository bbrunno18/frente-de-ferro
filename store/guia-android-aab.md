# Do código ao Google Play
O que é **seu** (precisa da sua conta e identidade) e o que já está **pronto**.

1. **Seu:** criar a conta em play.google.com/console (US$ 25, uma vez) e confirmar a identidade.
2. **Seu:** gerar a chave que assina o jogo, uma única vez, no seu computador:
   `keytool -genkeypair -v -keystore ffr-release.jks -alias ffr -keyalg RSA -keysize 2048 -validity 10000`
   Guarde o arquivo e as senhas em dois lugares. Nunca envie ao repositório, que é público.
3. **Seu:** no GitHub, em Settings, Secrets and variables, Actions, criar quatro segredos: `ANDROID_KEYSTORE_BASE64` (saída de `base64 -w0 ffr-release.jks`),
   `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`ffr`) e `ANDROID_KEY_PASSWORD`.
4. **Pronto:** em Actions, "Apps", Run workflow. Com os segredos no lugar, sai o `.aab` assinado, que é o arquivo que o Google pede.
5. **Pronto:** textos (`ficha-da-loja.md`), imagens (`graficos/`), classificação, segurança dos dados e página de privacidade.
6. **Seu:** enviar o `.aab` em Teste fechado e chamar testadores. Conta pessoal nova precisa de 12 pessoas inscritas por 14 dias seguidos; convide umas 20, porque desistências contam.
7. **Seu:** pedir acesso à produção e publicar aos poucos (10% a 20% primeiro).

Versão do Android exigida: nível 36, que o projeto já usa (`android/variables.gradle`). Um app lançado como grátis não pode virar pago depois; vender itens dentro dele continua possível.
