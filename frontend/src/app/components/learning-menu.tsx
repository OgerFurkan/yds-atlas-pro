import { ChevronDown, GraduationCap } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { learningActivities } from "../config/learning-activities";

export function LearningMenu({
  active,
  onChoose,
}: {
  active: boolean;
  onChoose: (screen: (typeof learningActivities)[number]["screen"]) => void;
}) {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="atlas-nav-item group h-11 w-full justify-start text-sm md:w-auto"
          aria-current={active ? "page" : undefined}
        >
          <GraduationCap size={18} />
          <span className="atlas-nav-item__label">{t("nav.learn")}</span>
          <ChevronDown
            size={14}
            className="ml-auto transition-transform group-data-[state=open]:rotate-180 md:ml-1"
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        sideOffset={18}
        align="start"
        className="atlas-header__popup w-[min(340px,calc(100vw-24px))] rounded-xl p-2"
      >
        <DropdownMenuLabel className="atlas-header__menu-label px-3 py-2 text-xs font-semibold tracking-wider">
          {t("nav.learningGames")}
        </DropdownMenuLabel>
        {learningActivities.map((activity) => (
          <DropdownMenuItem
            key={activity.id}
            className="atlas-header__menu-item cursor-pointer gap-3 rounded-lg p-3"
            onSelect={() => onChoose(activity.screen)}
          >
            <span className="atlas-header__menu-icon grid size-11 shrink-0 place-items-center rounded-xl">
              <activity.icon size={23} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 font-semibold">{t("nav.dailyTask")}</span>
              <span className="atlas-header__menu-description mt-1 block text-xs leading-5">
                {t("nav.learnWords")}
              </span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
