export const ENCODINGS = [
  { value: 'auto', label: '自动检测' },
  { value: 'utf-8', label: 'UTF-8' },
  { value: 'gb18030', label: 'GB18030 / GBK' },
  { value: 'big5', label: 'Big5（繁体）' },
  { value: 'utf-16le', label: 'UTF-16 LE' },
  { value: 'utf-16be', label: 'UTF-16 BE' },
];

const ENCODING_LABELS = {
  'utf-8': 'UTF-8',
  gb18030: 'GB18030 / GBK',
  big5: 'Big5',
  'utf-16le': 'UTF-16 LE',
  'utf-16be': 'UTF-16 BE',
};

export function normalizeEncoding(value) {
  const v = String(value || '').toLowerCase().replace(/[_\s]/g, '-');
  if (v === 'auto') return 'auto';
  if (v === 'utf8' || v === 'utf-8') return 'utf-8';
  if (v === 'gbk' || v === 'gb2312' || v === 'gb18030' || v === 'gb-18030' || v === 'cp936') return 'gb18030';
  if (v === 'big5' || v === 'big-5' || v === 'cp950') return 'big5';
  if (v === 'utf-16le' || v === 'utf16le' || v === 'utf-16-le') return 'utf-16le';
  if (v === 'utf-16be' || v === 'utf16be' || v === 'utf-16-be') return 'utf-16be';
  return 'utf-8';
}

export function encodingLabel(encoding) {
  return ENCODING_LABELS[normalizeEncoding(encoding)] || 'UTF-8';
}

export function toUint8Array(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (data && data.type === 'Buffer' && Array.isArray(data.data)) return new Uint8Array(data.data);
  if (Array.isArray(data)) return new Uint8Array(data);
  return new Uint8Array(0);
}

// High-frequency characters in both simplified and traditional Chinese, plus
// common punctuation. Used to score candidate decodings of legacy encodings.
const COMMON_CHARS = new Set(
  (
    '的一是不了在人有我他这个們們中来來上大为為和国國地到以说說时要時就出会會可也你对對生能而子那得于於着著下自之年过過发發后後作里裡用道行所然家种種事成方多经經么麼去法学學如都同现現当當没沒动動面起看定天分还還进進好小部其些主样樣理心她本前开開但因只从從想实實日军軍者意无力與它长長把机機十民第公此已工使情明性知全三又关關点點正业業外将將两兩高间間由问問很最重并並物手应應战戰向头頭文体體政美相见見被利什二等产產或新己制身果加西斯月话話合回特代内內信表化老给給世位次度门門任常先海通教儿兒原东東声聲提立及比员員解水名真论論处處走义義各入几口认認条條平系气氣题題活尔爾更别別打女变變四神总總何电電数數安少报報才结結反受目太量再感建务務做接必场場件计計管期市直德资資命山金指克许許统統区區保至队隊形社便空决決治展马馬科司五基眼书書非则則听聽白却卻界达達光放强強即像难難且权權思王象完设設式色路记記南品住告类類求据據程北边邊死张張该該交规規万萬取拉格望觉覺术術领領共确確传傳师師观觀清今切院让讓识識候带帶导導争爭运運笑飞飛风風步改收根干干造言联聯持组組每济濟车車亲親极極林服快办辦议議往元英士证證近失转轉夫令准準布始怎呢存未远遠叫台台单單影具罗羅字爱愛击擊流备備兵连連调調深商算质質团團集百需价價花党黨华華城石级級整府离離况況亚亞请請技际際约約示复復病息究线線似官火断斷精满滿支视視消越器容照须須九增研写寫称稱企八功吗嗎包片史委乎查轻易輕易早曾除农農找装裝广廣显顯吧阿李标標谈談吃图圖念六引历歷首医醫局突专專费費号號尽盡另周较較注语語仅僅考落青随隨选選列武红紅响響虽雖推势勢参參希古众眾构構房半节節土投某案黑维維革划劃敌敵致陈陳律足态態护護七兴興派孩验驗责責营營星够夠章音跟志底站严嚴巴例防族供效续續施留讲講型料终終答紧緊黄黃绝絕奇察母京段依批群项項故按河米围圍江织織害斗双雙境客纪紀采採举舉杀殺攻父苏蘇密低朝友诉訴止细細愿願千值仍男钱錢破网網热熱助倒育属屬坐帝限船脸臉职職速刻乐樂否刚剛威毛状狀率甚独獨球般普怕弹彈校苦创創假久错錯承印晚兰蘭试試股拿脑腦预預谁誰益阳陽若哪微尼继繼送急血惊驚伤傷素药藥适適波夜省初喜卫衛源食险險待述陆陸习習置居劳勞财財环環排福纳納欢歡雷警获獲模充负負云雲停木游龙龍树樹疑层層冷洲冲衝射略范竟句室异異激汉漢村哈策演简簡卡罪判担擔州静靜退既衣您宗积積余餘痛检檢差富灵靈协協角占配征修皮挥揮胜勝降阶階审審沉坚堅善妈媽刘劉读讀啊超免压壓银銀买買皇养養伊怀懷执執副乱亂抗犯追帮幫宣佛岁歲航优優怪香著田铁鐵控税稅左右份穿艺藝背阵陣草脚腳概恶惡块塊顿頓敢守酒岛島托央户戶烈洋哥索胡款靠评評版宝寶座释釋景顾顧弟登货貨互付伯慢欧歐换換闻聞危忙核暗姐介坏壞讨討丽麗良序升监監临臨亮露永呼味野架域沙掉括舰艦鱼魚杂雜误誤湾灣吉减減编編楚肯测測败敗屋跑梦夢散温溫困剑劍渐漸封救贵貴枪槍缺楼樓县縣尚毫移娘朋画畫班智亦耳恩短掌恐遗遺固席松秘谢謝鲁魯遇康虑慮幸均销銷钟鐘诗詩藏赶趕剧劇票损損忽巨炮旧舊端探湖录錄叶葉春乡鄉附吸予礼禮港雨呀板庭妇婦归歸睛饭飯额額含顺順输輸摇搖招婚脱脫补補谓謂督毒油疗療旅泽澤材灭滅逐莫笔筆亡鲜鮮词詞圣聖择擇寻尋厂廠睡博勒烟煙授诺諾伦倫岸奥奧唐卖賣俄炸载載洛健堂旁宫宮喝借君禁阴陰园園谋謀宋避抓荣榮姑孙孫逃牙束跳顶頂玉镇鎮雪午练練迫爷爺篇肉嘴馆館遍凡础礎洞卷坦牛宁寧纸紙诸諸训訓私庄莊祖丝絲翻暴森塔默握戏戲隐隱熟骨访訪弱蒙歌店鬼软軟典欲萨薩伙遭盘盤爸扩擴盖蓋弄雄稳穩忘亿億刺拥擁徒姆杨楊齐齊赛賽趣曲刀床迎冰虚虛玩析窗醒妻透购購替塞努休虎扬揚途侵刑绿綠兄迅套贸貿毕畢唯谷轮輪库庫迹跡尤竞競街促延震弃棄甲伟偉麻川申缓緩潜潛闪閃售灯燈针針哲络絡抵朱埃抱鼓植纯純夏忍页頁杰傑筑築折郑鄭贝貝尊吴吳秀混臣雅振染盛怒舞圆圓搞狂措姓残殘秋培迷诚誠宽寬宇猛摆擺梅毁毀伸摩盟末乃悲拍丁赵趙硬麦麥蒋蔣操耶阻订訂彩抽赞贊魔纷紛沿喊违違妹浪汇匯币幣丰豐蓝藍殊献獻桌啦瓦莱萊援译譯夺奪汽烧燒距裁偏符勇触觸课課敬哭懂墙牆袭襲召罚罰侠俠厅廳拜巧侧側韩韓冒债債曼融惯慣享戴童犹猶乘挂掛奖獎绍紹厚纵縱障讯訊涉彻徹刊丈爆乌烏役描洗玛瑪患妙镜鏡唱烦煩签簽仙彼弗症仿倾傾牌陷鸟鳥轰轟咱菜闭閉奋奮庆慶撤泪淚茶疾缘緣播朗杜奶季丹狗尾仪儀偷奔珠虫蟲驻駐孔宜艾桥橋淡翼恨繁寒伴叹嘆旦愈潮粮糧缩縮罢罷聚径徑恰挑袋灰捕徐珍幕映裂泰隔启啟尖忠累炎暂暫估泛荒偿償横橫拒忆憶孤鼻闹鬧羊呆厉厲衡胞零穷窮舍码碼赫婆魂灾災洪腿胆膽津俗辩辯胸晓曉劲勁贫貧仁偶辑輯邦恢赖賴圈摸仰润潤堆碰艇稍迟遲辆輛废廢净淨凶署壁御奉旋冬矿礦抬蛋晨伏吹鸡雞倍糊秦盾杯租骑騎乏隆诊診奴摄攝丧喪污渡旗甘耐凭憑扎抢搶绪緒粗肩梁幻菲皆碎宙叔岩荡蕩综綜爬荷悉蒂返井壮壯薄悄扫掃敏碍礙殖详詳迪矛霍允幅撒剩凯凱颗顆骂罵赏賞液番箱贴貼漫酸郎腰舒眉忧憂浮辛恋戀餐吓嚇挺励勵辞辭艘键鍵伍峰尺昨黎辈輩贯貫侦偵滑券崇扰擾宪憲绕繞趋趨慈乔喬阅閱汗枝拖墨胁脅插箭腊臘粉泥氏拔骗騙凤鳳慧珠恩典序跋篇章回卷册冊集部编編著译譯注评評年版印刷出版发行發行'
    + '，。！？；：、“”‘’（）《》〈〉【】—…·「」『』～'
  ).split('')
);

const PUNCT = new Set('，。！？；：、“”‘’（）《》〈〉【】—…·「」『』～'.split(''));

function scoreDecoded(text) {
  let score = 0;
  let counted = 0;
  const limit = Math.min(text.length, 24000);
  for (let i = 0; i < limit; i += 1) {
    const ch = text[i];
    const code = ch.charCodeAt(0);
    if (code <= 0x20) continue;
    counted += 1;
    if (ch === '\uFFFD') { score -= 18; continue; }
    if (code >= 0x4e00 && code <= 0x9fff) {
      if (COMMON_CHARS.has(ch)) score += 3;
      else score -= 0.55;
      continue;
    }
    if (PUNCT.has(ch)) { score += 1.1; continue; }
    if (code >= 0x3000 && code <= 0x303f) { score += 0.6; continue; }
    if (code >= 0xff00 && code <= 0xffef) { score += 0.4; continue; }
    if (code >= 0xe000 && code <= 0xf8ff) { score -= 3; continue; }
    if (code >= 0x80 && code <= 0x2fff) { score -= 0.9; continue; }
    if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a) || (code >= 0x30 && code <= 0x39)) {
      score += 0.05;
    }
  }
  return { score, counted };
}

function hasUtf8Bom(bytes) {
  return bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
}

function hasUtf16LeBom(bytes) {
  return bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe;
}

function hasUtf16BeBom(bytes) {
  return bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff;
}

function detectUtf16NoBom(bytes) {
  const sampleLen = Math.min(bytes.length, 8192) & ~1;
  if (sampleLen < 16) return null;
  let evenZeros = 0;
  let oddZeros = 0;
  const pairs = sampleLen / 2;
  for (let i = 0; i < sampleLen; i += 2) {
    if (bytes[i] === 0) evenZeros += 1;
    if (bytes[i + 1] === 0) oddZeros += 1;
  }
  const evenRatio = evenZeros / pairs;
  const oddRatio = oddZeros / pairs;
  // UTF-16 text leaves NUL bytes in one lane: ASCII characters (newlines,
  // spaces, digits) become 0x00 in the high byte, and many CJK code points
  // still have a zero low byte. Even a few percent of lane-aligned NUL bytes
  // is a strong enough signal for a plain-text file.
  if (oddRatio > 0.04 && oddRatio > evenRatio * 2.5) return 'utf-16le';
  if (evenRatio > 0.04 && evenRatio > oddRatio * 2.5) return 'utf-16be';
  return null;
}

function tryDecode(bytes, encoding, fatal) {
  try {
    return new TextDecoder(encoding, { fatal: Boolean(fatal) }).decode(bytes);
  } catch (_) {
    return null;
  }
}

/**
 * Detect the most likely encoding of a TXT file.
 * @param {Uint8Array} input
 * @returns {'utf-8'|'gb18030'|'big5'|'utf-16le'|'utf-16be'}
 */
export function detectEncoding(input) {
  const bytes = toUint8Array(input);
  if (!bytes.length) return 'utf-8';

  if (hasUtf8Bom(bytes)) return 'utf-8';
  if (hasUtf16LeBom(bytes)) return 'utf-16le';
  if (hasUtf16BeBom(bytes)) return 'utf-16be';

  const utf16 = detectUtf16NoBom(bytes);
  if (utf16) return utf16;

  // Strict UTF-8 first.
  const strictUtf8 = tryDecode(bytes, 'utf-8', true);
  if (strictUtf8 !== null) return 'utf-8';

  // A mostly-valid UTF-8 file with a couple of broken bytes is still UTF-8.
  const looseUtf8 = tryDecode(bytes, 'utf-8', false) || '';
  const badCount = (looseUtf8.match(/\uFFFD/g) || []).length;
  if (looseUtf8.length > 0 && badCount / looseUtf8.length < 0.004) return 'utf-8';

  // Legacy Chinese encodings: compare decoded sample quality.
  const sample = bytes.length > 80000 ? bytes.subarray(0, 80000) : bytes;
  const gbText = tryDecode(sample, 'gb18030', false) || '';
  const big5Text = tryDecode(sample, 'big5', false) || '';
  const gb = scoreDecoded(gbText);
  const big5 = scoreDecoded(big5Text);

  // Normalise by counted characters so unequal replacement behaviour doesn't dominate.
  const gbScore = gb.counted ? gb.score / gb.counted : -Infinity;
  const big5Score = big5.counted ? big5.score / big5.counted : -Infinity;
  if (big5Score > gbScore + 0.12) return 'big5';
  return 'gb18030';
}

/**
 * Decode raw bytes to clean text.
 * @param {Uint8Array} input
 * @param {string} encodingChoice 'auto' or a concrete encoding
 */
export function decodeBook(input, encodingChoice = 'auto') {
  const bytes = toUint8Array(input);
  const choice = normalizeEncoding(encodingChoice);
  const resolved = choice === 'auto' ? detectEncoding(bytes) : choice;
  let decoder;
  try {
    decoder = new TextDecoder(resolved, { fatal: false });
  } catch (_) {
    decoder = new TextDecoder('utf-8', { fatal: false });
  }
  let text = decoder.decode(bytes);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  text = text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u2028\u2029]/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\ufeff/g, '');
  return { text, encoding: resolved };
}
