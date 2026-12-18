// MiSans（小米，免费商用）从 npm 包 misans 打进应用资源，不走网络。
// 每个字重按小米官方切片拆成几十个 woff2，靠 unicode-range 按需加载，覆盖全部汉字。
import 'misans/lib/Normal/MiSans-Regular.min.css';
import 'misans/lib/Normal/MiSans-Medium.min.css';
import 'misans/lib/Normal/MiSans-Semibold.min.css';
import 'misans/lib/Normal/MiSans-Bold.min.css';
