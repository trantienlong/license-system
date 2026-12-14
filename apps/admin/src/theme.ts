import type { ThemeConfig } from 'antd';

/**
 * Bảng màu và kích thước chung của web admin. Chỉ đổi màu chủ đạo, nền, bo góc, font; giữ nguyên màu
 * trạng thái của antd (xanh lá, cam, đỏ) vì màu "còn X ngày" và Tag trạng thái dựa vào chúng (UX mục 1).
 */
export const BRAND = {
  primary: '#4f46e5',
  primaryHover: '#6366f1',
  siderBg: '#0f172a',
  siderBgDeep: '#0b1222',
  layoutBg: '#f4f6fb',
  border: '#e2e8f0',
  borderSoft: '#edf0f5',
  heading: '#0f172a',
  text: '#1e293b',
  textSecondary: '#64748b',
} as const;

const FONT_FAMILY =
  "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

export const appTheme: ThemeConfig = {
  token: {
    colorPrimary: BRAND.primary,
    colorInfo: BRAND.primary,
    colorLink: BRAND.primary,
    colorLinkHover: BRAND.primaryHover,
    colorBgLayout: BRAND.layoutBg,
    colorTextHeading: BRAND.heading,
    colorText: BRAND.text,
    colorTextSecondary: BRAND.textSecondary,
    colorBorder: BRAND.border,
    colorBorderSecondary: BRAND.borderSoft,
    borderRadius: 10,
    borderRadiusLG: 14,
    borderRadiusSM: 6,
    fontFamily: FONT_FAMILY,
    fontSizeHeading3: 22,
    controlHeight: 36,
    boxShadowTertiary: '0 1px 2px rgba(15, 23, 42, 0.04), 0 2px 8px rgba(15, 23, 42, 0.05)',
  },
  components: {
    Layout: {
      siderBg: BRAND.siderBg,
      headerBg: '#ffffff',
      bodyBg: BRAND.layoutBg,
      headerHeight: 64,
      headerPadding: '0 24px',
    },
    Menu: {
      darkItemBg: BRAND.siderBg,
      darkSubMenuItemBg: BRAND.siderBgDeep,
      darkPopupBg: BRAND.siderBg,
      darkItemColor: '#cbd5e1',
      darkItemHoverColor: '#ffffff',
      darkItemHoverBg: 'rgba(255, 255, 255, 0.06)',
      darkItemSelectedBg: BRAND.primary,
      darkItemSelectedColor: '#ffffff',
      darkGroupTitleColor: '#64748b',
      itemBorderRadius: 10,
      itemMarginInline: 12,
      itemHeight: 42,
      iconSize: 16,
    },
    Card: {
      headerFontSize: 15,
    },
    Table: {
      headerBg: '#f8fafc',
      headerColor: '#475569',
      headerSplitColor: 'transparent',
      rowHoverBg: '#f5f7ff',
    },
    Button: {
      fontWeight: 500,
      primaryShadow: '0 4px 12px rgba(79, 70, 229, 0.25)',
    },
    Statistic: {
      contentFontSize: 28,
    },
  },
};
