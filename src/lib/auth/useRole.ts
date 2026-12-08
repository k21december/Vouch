import { useTheme } from "./ThemeProvider";

export function useRole() {
    const { role, can } = useTheme();
    return { role, can };
}
