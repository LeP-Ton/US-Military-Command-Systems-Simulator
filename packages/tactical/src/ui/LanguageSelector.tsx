import { useI18n, type Language } from "../i18n/I18n";
import { TopbarSelector } from "./TopbarSelector";

interface LanguageOption {
  id: Language;
  shortLabel: string;
  nativeLabel: string;
}

/**
 * 所有可选语言集中维护在这里。后续增加语言时只需扩展语言目录与本列表，
 * 顶部工具栏不再依赖“两种语言互相翻转”的特殊逻辑。
 */
export const languageOptions = [
  { id: "zh", shortLabel: "中文", nativeLabel: "简体中文" },
  { id: "en", shortLabel: "EN", nativeLabel: "English" },
] satisfies readonly LanguageOption[];

export function LanguageSelector() {
  const { language, setLanguage, copy } = useI18n();
  const currentOption = languageOptions.find((option) => option.id === language) ?? languageOptions[0];
  return <TopbarSelector className="language-selector" label={copy.app.selectLanguage}
    title={copy.app.languageDialogTitle} trigger={currentOption.shortLabel} value={language} onChange={setLanguage}
    options={languageOptions.map((option) => ({
      id: option.id,
      content: <>
        <span className="language-option-code">{option.id.toUpperCase()}</span>
        <span className="language-option-name">{option.nativeLabel}</span>
        {option.id === language && <span className="language-option-status">{copy.app.currentLanguage}</span>}
      </>,
    }))} />;
}
