# A última agência

O capítulo usa 14 posições do [Unicad, Banco Central do Brasil](https://www.bcb.gov.br/estabilidadefinanceira/agencias-postos-filiais). Os cortes correspondem a dezembro de 2013 a 2025 e a novembro de 2026. O dia de cada posição vem do cabeçalho da própria planilha. A rede detalhada do Atlas tem data própria e continua independente deste histórico.

## Leitura do mapa

A população de referência do capítulo são os 3.669 municípios com pelo menos uma agência em dezembro de 2013. Cada corte mostra quais deles estão sem agência naquele mês. Um município que volta a ter agência sai da contagem de perdas. Os municípios que passaram a ter agência depois da data inicial permanecem na base para consulta e conciliação. Os cortes anuais não identificam o mês exato de um fechamento nem sua causa.

Os pontos usam uma referência geográfica fixa por município. As barras mostram as UFs com mais municípios sem agência nesse grupo, com escala constante ao longo do filme. O verde indica a presença de pelo menos um posto de cooperativa e o terracota indica ausência desse tipo de posto. O violeta indica que a série de postos ainda estava indisponível.

Em novembro de 2026, 843 municípios da população inicial estavam sem agência. Dos 715 com posto de atendimento (PA), 440 tinham posto cooperativo (PAC). Em 188, todos os PAs eram de cooperativas. Os 128 restantes estavam sem PA. As planilhas de PA não incluem postos eletrônicos, correspondentes nem sedes de cooperativas. Um PA pode oferecer serviços específicos ou atender um público restrito.

## Histórico municipal

A consulta em `?view=rede` acompanha os 5.571 códigos da malha atual. A perda de agências é a redução líquida entre as duas posições. Perder a última exige contagem inicial positiva e final zero. O endereço `?view=rede&recorte=lastAgency&de=201312&ate=202611` reproduz o grupo final do filme. O link “Histórico municipal” leva a data selecionada no capítulo, a UF filtrada e o município em destaque. Em dezembro de 2013, o link abre o período completo para permitir a comparação.

No recorte sem agência nem posto no fim, uma agência em 2013 confirma que o município tinha atendimento inicial, mesmo sem a série de postos. Entre os 1.074 municípios nessa situação em novembro de 2026, 128 tinham agência em dezembro de 2013. Para os demais 946, a cobertura inicial é desconhecida.

Para comparar as duas redes, a consulta começa em dez/2016. Os 5.570 municípios comparáveis até nov/2026 incluem 2.426 que perderam agências. Dos 716 que perderam a última, 617 tinham algum PA no fim e 99 ficaram sem ambos. Outros 644 começaram com postos e sem agência e terminaram sem nenhuma das duas modalidades. Assim, 743 perderam a cobertura no período. Os 1.074 sem agência nem posto em nov/2026 incluem mais 331 que já estavam nessa situação em dez/2016. No sentido inverso, 39 passaram a ter atendimento cadastrado.

O complemento `historico-unidades.json` registra as transições positivas para zero entre observações adjacentes, por modalidade (`agencies` e `posts`), período positivo e código IBGE. Cada grupo contém CNPJ-base, nome cadastral, tipo histórico de dependência e quantidade. Os totais coincidem com os da série municipal. O site mostra a última posição positiva de cada modalidade dentro do intervalo quando a quantidade final é zero. A planilha pode registrar mais de uma instituição naquele corte. Em 615 dos 644 municípios que dependiam só de postos, todos os registros da última posição com PA eram postos avançados do Bradesco (CNPJ-base 60746948, tipo PAA).

Os cortes não permitem distinguir o dia de uma saída, nem inferir que a digitalização foi sua causa. A ausência de agência e PA no município admite outros canais de atendimento presencial e não mede a distância percorrida pela população.

## Reprodução

Na raiz do projeto, com o ambiente de desenvolvimento configurado, instale o leitor opcional de planilhas antigas e execute o gerador.

```sh
.venv/bin/python -m pip install python-calamine==0.11.0
.venv/bin/python web/tools/export_last_branch.py --download
.venv/bin/python web/tools/export_network_history.py
.venv/bin/python -m pytest -q web/tests/test_last_branch*.py web/tests/test_network_history.py
node --test web/tests/last-branch*.test.mjs web/tests/network-history.test.mjs
```

O argumento `--download` baixa somente os ZIPs ausentes no cache local `data/cache/ultima-agencia/`. Sem esse argumento, a execução é offline. Use `--cache DIRETÓRIO` para apontar para outro acervo com os nomes originais do BC, como `201312AGENCIAS.zip` e `202611POSTOS.zip`. Use `--output ARQUIVO` para conferir uma geração em separado.

O arquivo de produção `web/public/data/territorio/ultima-agencia.json` traz em `sources` a URL, a data da posição, o tamanho, o SHA-256 e o total selecionado de cada um dos 25 arquivos, além do SHA-256 de `places.json`. A reprodução confere os hashes dos ZIPs contra a edição versionada. Uma alteração de fonte requer revisão antes de substituir a referência. A gravação é atômica, após processar todas as competências.

## Séries por código IBGE

Cada vetor segue a ordem de `periods`. O valor zero indica ausência de unidades no cadastro daquele corte. `null` indica série indisponível ou município ainda não instalado.

- `agencies` conta registros por CNPJ completo de bancos comerciais, bancos múltiplos e Caixa, mesmo recorte de `export_network.py`. A classificação histórica “Banco do Brasil - Banco Múltiplo” integra esse grupo. A ampliação do cadastro do BC para outros segmentos em julho de 2016 mantém o filtro bancário constante.
- `posts` conta todos os registros do arquivo POSTOS, inclusive modalidades especializadas como câmbio. `cooperatives` conta o subconjunto identificado como PAC e cooperativa de crédito. A comparação começa em dezembro de 2016, após a inclusão dos PACs e a separação dos postos eletrônicos em julho de 2016. Até 2015, os dois campos são `null`. O PAC de cada corte reflete o cadastro daquela mesma data. Sua presença não comprova a conversão de uma agência ou a substituição integral dos serviços.
- Os 5.571 códigos seguem `territorio/places.json`. As regiões administrativas do Distrito Federal ficam sob Brasília. Boa Esperança do Norte (MT) só entra a partir de 2025. De 2021 em diante o código IBGE vem nas planilhas. Para os anos anteriores, a chave é UF e nome normalizado, com as grafias observadas nos anos codificados e seis equivalências históricas explícitas em `ALIASES`. Chave ambígua ou sem correspondência interrompe a geração.

## Ajustes de leitura

Em dezembro de 2019, uma linha da Caixa em Campo Grande (MS) traz duas colunas adicionais no endereço. O gerador recupera município e UF nas colunas deslocadas para aquele CNPJ e CEP.

Nos postos, sete ocorrências de deslocamento de colunas são tratadas pelo período, CEP, município e UF. Elas abrangem Guaramirim (2018–2020), Campinas (2019), Minaçu e Tibau do Sul (2020) e São José do Rio Preto (2026). A última linha citada não traz código IBGE ou identificador da instalação. Em 2025 e 2026, um posto registrado como GOIANA em Goiás tem código IBGE vazio. O identificador de instalação, o CEP 74115-100 e a UF permitem vinculá-lo a Goiânia.
