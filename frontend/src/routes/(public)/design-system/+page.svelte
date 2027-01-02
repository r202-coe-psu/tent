<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ClipboardList from '@lucide/svelte/icons/clipboard-list';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import Copy from '@lucide/svelte/icons/copy';
	import ShieldAlert from '@lucide/svelte/icons/shield-alert';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import Users from '@lucide/svelte/icons/users';
	import Compass from '@lucide/svelte/icons/compass';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import Clock from '@lucide/svelte/icons/clock';
	import House from '@lucide/svelte/icons/house';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import Check from '@lucide/svelte/icons/check';
	import Plus from '@lucide/svelte/icons/plus';
	import Upload from '@lucide/svelte/icons/upload';
	import Camera from '@lucide/svelte/icons/camera';
	import Eye from '@lucide/svelte/icons/eye';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import Search from '@lucide/svelte/icons/search';
	import Code from '@lucide/svelte/icons/code';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import HeartPulse from '@lucide/svelte/icons/heart-pulse';
	import Layers from '@lucide/svelte/icons/layers';
	import LayoutGrid from '@lucide/svelte/icons/layout-grid';
	import Palette from '@lucide/svelte/icons/palette';
	import Type from '@lucide/svelte/icons/type';
	import Ruler from '@lucide/svelte/icons/ruler';
	import MousePointerClick from '@lucide/svelte/icons/mouse-pointer-click';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import Tablet from '@lucide/svelte/icons/tablet';
	import Laptop from '@lucide/svelte/icons/laptop';
	import Monitor from '@lucide/svelte/icons/monitor';
	import Inbox from '@lucide/svelte/icons/inbox';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import Accessibility from '@lucide/svelte/icons/accessibility';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import Utensils from '@lucide/svelte/icons/utensils';
	import BookText from '@lucide/svelte/icons/book-text';
	import NotebookPen from '@lucide/svelte/icons/notebook-pen';
	import HistoryIcon from '@lucide/svelte/icons/history';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import Building2 from '@lucide/svelte/icons/building-2';
	import User from '@lucide/svelte/icons/user';
	import Heart from '@lucide/svelte/icons/heart';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import Folder from '@lucide/svelte/icons/folder';

	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import { DateRangePicker } from '$lib/components/ui/date-picker/index.js';
	import * as RadioGroup from '$lib/components/ui/radio-group/index.js';
	import { SearchSelect } from '$lib/components/ui/search-select/index.js';
	import * as ToggleGroup from '$lib/components/ui/toggle-group/index.js';
	import DatePicker from '$lib/components/date-picker.svelte';
	import TimePicker from '$lib/components/time-picker.svelte';
	import * as Alert from '$lib/components/ui/alert/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Button, buttonVariants } from '$lib/components/ui/button/index.js';
	import * as Card from '$lib/components/ui/card/index.js';
	import LoadingScreen from '$lib/components/loading-screen.svelte';
	import * as Table from '$lib/components/ui/table/index.js';
	import * as Tabs from '$lib/components/ui/tabs/index.js';
	import FolderTabs from '$lib/components/folder-tabs.svelte';
	import { TAB_TONE_CLASS, type FolderTab } from '$lib/components/folder-tabs';
	import PaginationControls from '$lib/components/pagination-controls.svelte';
	import StaffPageShell from '$lib/components/staff-page-shell.svelte';
	import SystemBanner from '$lib/components/system-banner.svelte';
	import { QtyStepper, TICKET_STATUS_LABELS, TicketStatusBadge } from '$lib/features/distribution';
	import { MasterTagInput } from '$lib/features/master-data';
	import { ReadinessStatusBadge } from '$lib/features/shelter-readiness';
	import { formatThaiShortDate } from '$lib/utils/date';
	import { toast } from 'svelte-sonner';
	import { colors, DOMAIN_IDS } from '$lib/tokens';

	// Same look as the count cards on /onsite/people (evacuee-queue-view.svelte)
	const specCards = [
		{
			title: 'รอรายงานตัว',
			value: 148,
			note: 'ลงทะเบียนล่วงหน้า / ออนไลน์',
			icon: CalendarClock,
			card: 'border-blue-300 bg-blue-50 ring-2 ring-blue-500/20',
			titleColor: 'text-blue-900',
			iconBox: 'bg-blue-100 text-blue-700'
		},
		{
			title: 'รอส่งต่อจุดคัดกรองสุขภาพ',
			value: 8,
			note: 'รอตรวจแพทย์ 7 · รอจัดโซน 1',
			icon: Clock,
			card: 'border-slate-200/80 bg-white',
			titleColor: 'text-amber-900',
			iconBox: 'bg-amber-100 text-amber-700'
		},
		{
			title: 'พักในศูนย์แล้ว',
			value: 6,
			note: 'ยืนยันถึงโซนแล้ว 4 คน',
			icon: House,
			card: 'border-slate-200/80 bg-white',
			titleColor: 'text-green-900',
			iconBox: 'bg-green-100 text-green-700'
		}
	];

	const mainColors = [
		{ name: 'ปุ่มหลัก', use: '#124481', code: 'bg-primary', bg: 'bg-primary' },
		{
			name: 'กรมเข้ม (ชื่อหน้าหลังบ้าน, Footer)',
			use: '#0A2647',
			code: 'bg-[#0A2647]',
			bg: 'bg-[#0A2647]'
		},
		{ name: 'พื้นหลังหน้า', use: '#F8FAFC', code: 'bg-[#F8FAFC]', bg: 'bg-[#F8FAFC]' },
		{ name: 'พื้นการ์ด', use: '#FFFFFF', code: 'bg-white', bg: 'bg-white' },
		{ name: 'สำเร็จ / พร้อม', use: 'เขียว', code: 'emerald', bg: 'bg-emerald-600' },
		{ name: 'ต้องระวัง', use: 'เหลือง', code: 'amber', bg: 'bg-amber-500' },
		{ name: 'ผิดพลาด / ลบ', use: 'แดง', code: 'destructive', bg: 'bg-destructive' },
		{ name: 'กำลังดำเนินการ', use: 'ฟ้า', code: 'blue', bg: 'bg-blue-600' }
	];

	const textStyles = [
		{
			name: 'ชื่อหน้า (ลงทะเบียน)',
			classes: 'text-2xl font-bold tracking-tight text-slate-900 md:text-3xl'
		},
		{
			name: 'ชื่อหน้า (หลังบ้านอื่น)',
			classes: 'text-2xl sm:text-3xl font-bold tracking-tight text-[#0A2647]'
		},
		{ name: 'หัวข้อใหญ่', classes: 'text-xl font-bold text-slate-900' },
		{ name: 'ชื่อการ์ด', classes: 'text-base font-semibold text-slate-800' },
		{ name: 'เนื้อหาทั่วไป', classes: 'text-base text-slate-700' },
		{ name: 'ชื่อช่องกรอก', classes: 'text-sm font-semibold text-slate-700' },
		{ name: 'คำอธิบายเพิ่มเติม', classes: 'text-sm text-slate-500' },
		{ name: '1,234', classes: 'text-4xl font-bold text-slate-900 tabular-nums' }
	];

	// Standard keyboard focus ring; the shared components still ship a faint one.
	const FOCUS_RING =
		'focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2';

	// Page State
	let copiedKey = $state<string | null>(null);
	const deviceNotes = {
		mobile: 'มือถือ: เรียงลงมาแถวเดียว ปุ่มเต็มความกว้าง',
		'tablet-portrait': 'แท็บเล็ตแนวตั้ง: วางข้างกัน 2 ช่อง',
		'tablet-landscape': 'แท็บเล็ตแนวนอน: รายชื่ออยู่ซ้าย รายละเอียดอยู่ขวา',
		desktop: 'คอมพิวเตอร์: เหมือนแท็บเล็ตแนวนอน และใส่การ์ดได้ 4 ใบต่อแถว'
	};
	let responsivePreviewMode = $state<'mobile' | 'tablet-portrait' | 'tablet-landscape' | 'desktop'>(
		'tablet-portrait'
	);

	// Same tabs as the evacuee profile and the shelter settings page
	type DemoTab = FolderTab & { desc: string };
	const personTabs: DemoTab[] = [
		{
			id: 'general',
			domId: 'ds-person-tab-general',
			label: 'ข้อมูลทั่วไป',
			short: 'ทั่วไป',
			icon: User,
			tone: 'sky',
			desc: 'ข้อมูลส่วนบุคคล โซนที่พัก การส่งต่อ สิ่งที่นำมาด้วย และบันทึกการเปลี่ยนแปลง'
		},
		{
			id: 'health',
			domId: 'ds-person-tab-health',
			label: 'ข้อมูลสุขภาพ',
			short: 'สุขภาพ',
			icon: Heart,
			tone: 'rose',
			desc: 'โรคประจำตัว ยา การแพ้ และความต้องการพิเศษ'
		},
		{
			id: 'family',
			domId: 'ds-person-tab-family',
			label: 'ข้อมูลครัวเรือน',
			short: 'ครัวเรือน',
			icon: Users,
			tone: 'teal',
			desc: 'สมาชิกครัวเรือน หัวหน้าครัวเรือน ผู้ติดต่อฉุกเฉิน และใครระบุคนนี้เป็นผู้ติดต่อ'
		},
		{
			id: 'food',
			domId: 'ds-person-tab-food',
			label: 'การรับอาหาร',
			short: 'การรับอาหาร',
			icon: Utensils,
			tone: 'amber',
			desc: 'ประวัติการรับอาหารทั้งหมดของคนนี้ รวมครั้งที่มีคนรับแทน'
		},
		{
			id: 'incidents',
			domId: 'ds-person-tab-incidents',
			label: 'บันทึกเหตุการณ์',
			short: 'เหตุการณ์',
			icon: NotebookPen,
			tone: 'violet',
			desc: 'เหตุที่แจ้งผ่านระบบแจ้งเหตุซึ่งคนนี้เป็นผู้แจ้ง ผู้เสียหาย หรือคู่กรณี'
		},
		{
			id: 'consent',
			domId: 'ds-person-tab-consent',
			label: 'ความยินยอม',
			short: 'ความยินยอม',
			icon: ShieldCheck,
			tone: 'slate',
			desc: 'ความยินยอมในการใช้ข้อมูล และการแสดงในระบบค้นหาญาติ'
		}
	];
	const shelterTabs: DemoTab[] = [
		{
			id: 'general',
			domId: 'ds-shelter-tab-general',
			label: 'ข้อมูลทั่วไป',
			short: 'ทั่วไป',
			icon: Building2,
			tone: 'sky',
			desc: 'ศูนย์นี้คืออะไร อยู่ไหน ติดต่อใคร สถานะตอนนี้ และโซนที่พักกับความจุ',
			status: { kind: 'dirty', label: 'มีการแก้ไขที่ยังไม่บันทึก' }
		},
		{
			id: 'features',
			domId: 'ds-shelter-tab-features',
			label: 'ตั้งค่าฟีเจอร์',
			short: 'ฟีเจอร์',
			icon: SlidersHorizontal,
			tone: 'violet',
			desc: 'เปิด/ปิดฟีเจอร์ที่ศูนย์นี้ใช้ — หน้าสาธารณะ การส่งต่อ ตู้ Kiosk และขั้นตอนที่บันทึกตอนลงทะเบียน'
		},
		{
			id: 'service-points',
			domId: 'ds-shelter-tab-service-points',
			label: 'จุดบริการ',
			short: 'จุดบริการ',
			icon: MapPin,
			tone: 'teal',
			desc: 'จุดแจกอาหาร จุดเก็บของ และจุดจอดรถภายในศูนย์'
		},
		{
			id: 'site',
			domId: 'ds-shelter-tab-site',
			label: 'ข้อมูลสถานที่',
			short: 'สถานที่',
			icon: BookText,
			tone: 'amber',
			desc: 'กรอกครั้งเดียว แก้น้อย — พื้นที่ใช้สอย ที่อยู่ บุคลากร ห้องน้ำและพื้นที่ส่วนกลาง สาธารณูปโภค ความเสี่ยง',
			status: { kind: 'invalid', label: 'มีข้อมูลที่ต้องแก้ไข' }
		},
		{
			id: 'policy',
			domId: 'ds-shelter-tab-policy',
			label: 'ข้อมูลนโยบาย',
			short: 'นโยบาย',
			icon: ShieldCheck,
			tone: 'rose',
			desc: 'กติกาที่ศูนย์ใช้กับผู้เข้าพัก — การรับผู้พักพิงและกลุ่มเปราะบาง สัตว์เลี้ยง สัมภาระ และการจอดรถ'
		},
		{
			id: 'history',
			domId: 'ds-shelter-tab-history',
			label: 'ประวัติการแก้ไข',
			short: 'ประวัติ',
			icon: HistoryIcon,
			tone: 'slate',
			desc: 'การเปลี่ยนแปลงข้อมูลศูนย์ทุกแท็บ — ใคร แก้อะไร เมื่อไร'
		}
	];
	let personTab = $state('general');
	let shelterTab = $state('general');
	const folderTabDemos = $derived([
		{
			key: 'ds-person',
			title: 'โปรไฟล์ผู้พักพิง',
			aria: 'หมวดข้อมูลผู้พักพิง',
			tabs: personTabs,
			active: personTab,
			select: (id: string) => (personTab = id)
		},
		{
			key: 'ds-shelter',
			title: 'ตั้งค่าศูนย์พักพิง',
			aria: 'หมวดข้อมูลศูนย์พักพิง',
			tabs: shelterTabs,
			active: shelterTab,
			select: (id: string) => (shelterTab = id)
		}
	]);

	// Section Code View Toggles
	let showCode = $state<Record<string, boolean>>({
		spatial: false,
		a11y: false,
		uistates: false,
		responsive: false,
		motion: false,
		colors: false,
		typography: false,
		forms: false,
		badges: false,
		alerts: false,
		cards: false,
		tables: false,
		dialogs: false,
		navigation: false,
		folderTabs: false
	});

	// Interactive Demo States
	let sampleName = $state('สมชาย ใจดี');
	let sampleErrorInput = $state('REF-ERR-999');
	let sampleZone = $state('zone-a');
	let sampleDate = $state('2026-09-05');
	let sampleNote = $state('');
	let isNotifyOn = $state(false);
	const NOTE_MAX = 500;
	let sampleFind = $state('');
	let samplePassword = $state('example');
	let showPassword = $state(false);
	let sampleQty = $state('2');
	let sampleTags = $state(['diabetes', 'hypertension']);
	const tagOptions = [
		{
			code: 'diabetes',
			label_th: 'เบาหวาน',
			label_en: 'Diabetes',
			status: 'active' as const,
			is_default: false
		},
		{
			code: 'hypertension',
			label_th: 'ความดันสูง',
			label_en: 'Hypertension',
			status: 'active' as const,
			is_default: false
		},
		{
			code: 'asthma',
			label_th: 'หอบหืด',
			label_en: 'Asthma',
			status: 'active' as const,
			is_default: false
		}
	];
	let sampleSearch = $state('');
	let sampleTime = $state('08:30');
	let sampleRange = $state({ from: '2026-12-01', to: '2026-12-07' });
	let sampleMeal = $state('normal');
	let sampleRetrying = $state(false);
	function retrySample() {
		sampleRetrying = true;
		setTimeout(() => (sampleRetrying = false), 1500);
	}
	let uploadName = $state('');
	let uploadError = $state('');
	let uploadDrag = $state(false);
	let photoUrl = $state('');

	// Dropped files skip the input's `accept`, so the type is checked here too.
	function pickUpload(file: File | undefined) {
		if (!file) return;
		const ok = ['image/png', 'image/jpeg', 'image/webp'].includes(file.type);
		uploadName = ok ? file.name : '';
		uploadError = ok ? '' : 'ไฟล์นี้ใช้ไม่ได้ เลือกไฟล์ png, jpeg หรือ webp';
	}

	function clearPhoto() {
		if (photoUrl) URL.revokeObjectURL(photoUrl);
		photoUrl = '';
	}

	function pickPhoto(file: File | undefined) {
		if (!file?.type.startsWith('image/')) return;
		clearPhoto();
		photoUrl = URL.createObjectURL(file);
	}

	let sampleStatus = $state('fully_ready');
	let sampleTypes = $state(['อาหารปรุงสุก', 'ยา']);
	// Same colours as ReadinessQuestionItem.svelte
	const statusChoices = [
		{
			value: 'fully_ready',
			label: 'มีครบ',
			icon: CircleCheck,
			activeClass:
				'text-emerald-700 hover:bg-emerald-50/60 hover:text-emerald-800 data-[state=on]:border-emerald-400 data-[state=on]:bg-emerald-50 data-[state=on]:font-bold data-[state=on]:text-emerald-800'
		},
		{
			value: 'partial',
			label: 'มีบางส่วน',
			icon: CircleAlert,
			activeClass:
				'text-amber-700 hover:bg-amber-50/60 hover:text-amber-800 data-[state=on]:border-amber-400 data-[state=on]:bg-amber-50 data-[state=on]:font-bold data-[state=on]:text-amber-800'
		},
		{
			value: 'none',
			label: 'ไม่มี',
			icon: CircleX,
			activeClass:
				'text-rose-700 hover:bg-rose-50/60 hover:text-rose-800 data-[state=on]:border-rose-400 data-[state=on]:bg-rose-50 data-[state=on]:font-bold data-[state=on]:text-rose-800'
		}
	];
	const typeChoices = ['ทั่วไป', 'อาหารเด็ก', 'อาหารแห้ง', 'อาหารปรุงสุก', 'ยา', 'น้ำดื่ม'];
	let needSpecialCare = $state(true);
	let isDialogOpen = $state(false);
	const zoneOptions = [
		{ value: 'zone-a', label: 'อาคาร 1 - โซน A (กลุ่มทั่วไป)' },
		{ value: 'zone-b', label: 'อาคาร 2 - โซน B (กลุ่มเปราะบาง/ติดเตียง)' },
		{ value: 'zone-c', label: 'อาคาร 3 - โซน C (ครอบครัวมีเด็กเล็ก)' },
		{ value: 'zone-p', label: 'อาคาร 4 - โซน Pet (มีสัตว์เลี้ยง)' }
	];

	function toggleCode(section: string) {
		showCode[section] = !showCode[section];
	}

	function copySnippet(text: string, label: string) {
		navigator.clipboard.writeText(text);
		copiedKey = label;
		toast.success(`คัดลอก ${label} เรียบร้อยแล้ว`);
		setTimeout(() => {
			if (copiedKey === label) copiedKey = null;
		}, 2000);
	}

	const ticketRows = [
		{
			no: 'REQ-0012',
			by: 'สมชาย ใจดี',
			type: 'food',
			place: 'อาคาร 1',
			qty: 120,
			status: 'PENDING_PICK',
			at: '2026-12-05'
		},
		{
			no: 'REQ-0011',
			by: 'วิภา แสงทอง',
			type: 'supplies',
			place: 'อาคาร 2',
			qty: 40,
			status: 'IN_TRANSIT',
			at: '2026-12-04'
		},
		{
			no: 'REQ-0010',
			by: 'อนันต์ ศรีสุข',
			type: 'food',
			place: 'โรงอาหาร',
			qty: 1500,
			status: 'DISTRIBUTING',
			at: '2026-12-04'
		},
		{
			no: 'REQ-0009',
			by: 'สมชาย ใจดี',
			type: 'supplies',
			place: 'จุดปฐมพยาบาล',
			qty: 25,
			status: 'COMPLETED',
			at: '2026-12-02'
		},
		{
			no: 'REQ-0008',
			by: 'มาลี พูนผล',
			type: 'food',
			place: 'อาคาร 1',
			qty: 300,
			status: 'CANCELLED',
			at: '2026-12-01'
		},
		{
			no: 'REQ-0007',
			by: 'วิภา แสงทอง',
			type: 'food',
			place: 'อาคาร 2',
			qty: 180,
			status: 'COMPLETED',
			at: '2026-12-01'
		},
		{
			no: 'REQ-0006',
			by: 'อนันต์ ศรีสุข',
			type: 'supplies',
			place: 'อาคาร 1',
			qty: 60,
			status: 'PENDING_PICK',
			at: '2026-12-01'
		},
		{
			no: 'REQ-0005',
			by: 'มาลี พูนผล',
			type: 'food',
			place: 'โรงอาหาร',
			qty: 950,
			status: 'COMPLETED',
			at: '2026-12-01'
		},
		{
			no: 'REQ-0004',
			by: 'สมชาย ใจดี',
			type: 'supplies',
			place: 'จุดปฐมพยาบาล',
			qty: 15,
			status: 'COMPLETED',
			at: '2026-11-30'
		},
		{
			no: 'REQ-0003',
			by: 'วิภา แสงทอง',
			type: 'food',
			place: 'โรงอาหาร',
			qty: 800,
			status: 'COMPLETED',
			at: '2026-11-30'
		},
		{
			no: 'REQ-0002',
			by: 'อนันต์ ศรีสุข',
			type: 'supplies',
			place: 'อาคาร 2',
			qty: 75,
			status: 'CANCELLED',
			at: '2026-11-29'
		},
		{
			no: 'REQ-0001',
			by: 'มาลี พูนผล',
			type: 'food',
			place: 'อาคาร 1',
			qty: 220,
			status: 'COMPLETED',
			at: '2026-11-29'
		}
	] as const;
	const ticketTypes = [
		{ value: 'food', label: 'อาหาร' },
		{ value: 'supplies', label: 'พัสดุ' }
	];
	const ticketStatuses = (
		['PENDING_PICK', 'IN_TRANSIT', 'DISTRIBUTING', 'COMPLETED', 'CANCELLED'] as const
	).map((value) => ({ value, label: TICKET_STATUS_LABELS[value] }));
	const ticketPlaces = ['อาคาร 1', 'อาคาร 2', 'โรงอาหาร', 'จุดปฐมพยาบาล'].map((name) => ({
		value: name,
		label: name
	}));
	const EMPTY_FIELDS = {
		text: '',
		status: '',
		type: '',
		place: '',
		from: '',
		to: '',
		openOnly: false
	};
	let fieldDemo = $state({ ...EMPTY_FIELDS });
	const EMPTY_FILTER = { text: '', status: '', from: '', to: '' };
	let ticketFilter = $state({ ...EMPTY_FILTER });
	let ticketApplied = $state({ ...EMPTY_FILTER });
	const ticketFound = $derived(
		ticketRows.filter((r) => {
			const f = ticketApplied;
			const text = f.text.trim().toLowerCase();
			return (
				(r.no.toLowerCase().includes(text) || r.by.toLowerCase().includes(text)) &&
				(!f.status || r.status === f.status) &&
				(!f.from || r.at >= f.from) &&
				(!f.to || r.at <= f.to)
			);
		})
	);
	const TICKET_PAGE_SIZE = 10;
	let ticketPage = $state(1);
	const ticketStart = $derived((ticketPage - 1) * TICKET_PAGE_SIZE);
	const ticketShown = $derived(ticketFound.slice(ticketStart, ticketStart + TICKET_PAGE_SIZE));

	function searchTickets(event: SubmitEvent) {
		event.preventDefault();
		ticketApplied = { ...ticketFilter };
		ticketPage = 1;
	}

	function clearTickets() {
		ticketFilter = { ...EMPTY_FILTER };
		ticketApplied = { ...EMPTY_FILTER };
		ticketPage = 1;
	}

	const filterRules = [
		{
			data: 'ชื่อ เลขที่ เบอร์โทร รหัส',
			field: 'ช่องค้นหา',
			code: 'Input type="search"'
		},
		{
			data: 'สถานะ ประเภท หมวด',
			field: 'ช่องเลือก',
			code: 'Select'
		},
		{
			data: 'ตัวเลือกยาว เช่น จังหวัด อำเภอ',
			field: 'ช่องเลือกแบบค้นหา',
			code: 'SearchSelect'
		},
		{ data: 'ช่วงวันที่', field: 'ช่องช่วงวันที่', code: 'DateRangePicker' },
		{ data: 'เอาหรือไม่เอา', field: 'สวิตช์', code: 'Switch' },
		{ data: 'ดูรายการชุดเดิมคนละแบบ', field: 'ปุ่มสลับมุมมอง', code: 'Tabs' }
	];

	const VIEW_TAB =
		'min-h-9 px-4 font-semibold text-slate-700 data-[state=inactive]:hover:bg-slate-100 data-[state=inactive]:hover:text-slate-900 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-xs focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2';
	let ticketView = $state('ticket');
	const ticketsByPlace = $derived(
		ticketPlaces
			.map(({ value }) => ({ place: value, rows: ticketFound.filter((r) => r.place === value) }))
			.filter((group) => group.rows.length > 0)
	);

	const SNIPPETS = {
		a11y: `<script lang="ts">
  import { Button } from '$lib/components/ui/button/index.js';
  import { ReadinessStatusBadge } from '$lib/features/shelter-readiness';
  import Eye from '@lucide/svelte/icons/eye';
  import Settings from '@lucide/svelte/icons/settings';
<${'/script'}>

<!-- 1. Accessible Icon Button with Screen Reader Label & Touch Target (min 44x44px) -->
<Button variant="outline" size="icon" class="size-11 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2" aria-label="ตั้งค่าระบบ">
  <Settings />
</Button>

<!-- 2. Standard Button: h-11 -->
<Button class="h-11 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2">ปุ่มหลัก</Button>
<Button variant="outline" class="h-11 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2">ปุ่มรอง</Button>

<!-- ปุ่มในตาราง -->
<Button variant="outline" class="h-9 gap-1.5 rounded-lg border-slate-200 px-3 font-semibold text-slate-700 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2">
  <Eye class="size-3.5" />
  <span>ดูรายละเอียด</span>
</Button>

<!-- 3. Accessible Multi-modal Status Badge (Color + Icon + Text) -->
<ReadinessStatusBadge verdict="ready" />
<ReadinessStatusBadge verdict="not_ready" />

<!-- 4. Keyboard focus ring: 2px -->
<Button variant="outline" class="h-11 whitespace-normal focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2">
  ลองกด Tab มาที่ปุ่มนี้
</Button>`,

		uistates: `<script lang="ts">
  import * as Alert from '$lib/components/ui/alert/index.js';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Card from '$lib/components/ui/card/index.js';
  import LoadingScreen from '$lib/components/loading-screen.svelte';
  import AlertCircle from '@lucide/svelte/icons/alert-circle';
  import Inbox from '@lucide/svelte/icons/inbox';
  import RotateCw from '@lucide/svelte/icons/rotate-cw';

  // query = createQuery(...) ของหน้านั้น
  const retrying = $derived(query.isFetching);
  // โหลดครั้งแรกพลาดแล้วกดลองใหม่ isError จะเป็น false ระหว่างโหลด จึงต้องเช็ก isFetched ด้วย
  const loadFailed = $derived(query.isError || (query.isPending && query.isFetched));
<${'/script'}>

<!-- 1. Empty State Pattern -->
<Card.Root class="shadow-2xs border-dashed text-center">
  <Card.Content class="space-y-2">
    <Inbox class="mx-auto h-5 w-5 text-slate-400" />
    <h4 class="text-sm font-bold text-slate-900">ยังไม่มีรายชื่อผู้พักพิงในโซนนี้</h4>
    <p class="text-xs text-slate-500">เมื่อมีคนมาถึง กดปุ่มด้านล่างเพื่อลงทะเบียน</p>
    <Button class="h-11 w-full focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2">+ เริ่มลงทะเบียนคนแรก</Button>
  </Card.Content>
</Card.Root>

<!-- 2. Loading Pattern -->
<LoadingScreen />

<!-- 3. Load Error Pattern -->
{#if loadFailed}
  <Alert.Root variant="destructive" class="md:has-[>svg]:grid-cols-[auto_1fr_auto]">
    <AlertCircle />
    <Alert.Title>เกิดข้อผิดพลาด</Alert.Title>
    <Alert.Description>ไม่สามารถโหลดข้อมูลภาพรวมได้ กรุณาลองใหม่อีกครั้ง</Alert.Description>
    <Button
      variant="outline"
      class="col-span-full mt-2 h-11 w-full gap-2 md:col-span-1 md:col-start-3 md:row-span-2 md:row-start-1 md:mt-0 md:w-auto md:self-center focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
      disabled={retrying}
      onclick={() => query.refetch()}
    >
      <RotateCw class={retrying ? 'animate-spin' : ''} aria-hidden="true" />
      ลองใหม่
    </Button>
  </Alert.Root>
{/if}`,

		responsive: `<script lang="ts">
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Card from '$lib/components/ui/card/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
<${'/script'}>

<!-- 1. Tablet-Optimized Split View (Master-Detail) -->
<div class="grid grid-cols-1 gap-5 lg:grid-cols-12">
  <!-- Left Master List (5 cols on Tablet Landscape / Desktop) -->
  <Card.Root class="shadow-2xs gap-2 p-4 lg:col-span-5">
    <Input type="text" placeholder="ค้นหาผู้พักพิง..." class="h-11 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2" />
    <div class="rounded-lg bg-slate-100 p-3 text-sm font-semibold">นายสมชาย ใจดี (เต็นท์ A-12)</div>
    <div class="rounded-lg p-3 text-sm">นางกัญญารัตน์ สุขสวัสดิ์</div>
  </Card.Root>

  <!-- Right Detail View (7 cols on Tablet Landscape / Desktop) -->
  <Card.Root class="shadow-2xs gap-4 p-6 lg:col-span-7">
    <h3 class="text-lg font-bold text-slate-900">รายละเอียดผู้พักพิง: นายสมชาย ใจดี</h3>
    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div>
        <div class="text-xs font-semibold text-slate-500">เลขบัตร ปชช.</div>
        <div class="text-sm font-bold text-slate-800 tabular-nums">1-5099-00123-45-6</div>
      </div>
      <div>
        <div class="text-xs font-semibold text-slate-500">สถานะ Triage</div>
        <div class="text-sm font-semibold text-emerald-700">ปกติ (Green)</div>
      </div>
    </div>
  </Card.Root>
</div>

<!-- 2. Responsive Field Tablet Button: h-11 -->
<Button class="h-11 w-full sm:w-auto focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2">+ บันทึกข้อมูลคัดกรอง</Button>`,

		motion: `<script lang="ts">
  import { Button } from '$lib/components/ui/button/index.js';
<${'/script'}>

<!-- Button moves down 1px while pressed (built into Button) -->
<Button class="h-11 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2">ลองกดดู</Button>`,

		spatial: `<!-- Page Container: max-w-7xl, px-4 sm:px-6 lg:px-8, py-10 sm:py-16 -->
<div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-12 sm:space-y-16">
  <!-- Section: rounded-2xl, p-6 sm:p-10, border border-slate-200/80, shadow-2xs -->
  <section class="rounded-2xl border border-slate-200/80 bg-white p-6 sm:p-10 shadow-2xs space-y-6">
    ...
  </section>
</div>`,

		colors: `<!-- ปุ่มหลัก: ไม่ต้องใส่สีเอง -->
<Button class="h-11 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2">บันทึก</Button>

<!-- สีประจำฝ่าย เช่น ฝ่ายครัว -->
<div class="border border-domain-kitchen-border bg-domain-kitchen-subtle text-domain-kitchen-text">ครัว</div>`,

		typography: `<h1 class="text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">ชื่อหน้า (ลงทะเบียน)</h1>
<h1 class="text-2xl sm:text-3xl font-bold tracking-tight text-[#0A2647]">ชื่อหน้า (หลังบ้านอื่น)</h1>
<h2 class="text-xl font-bold text-slate-900">หัวข้อใหญ่</h2>
<h3 class="text-base font-semibold text-slate-800">ชื่อการ์ด</h3>
<p class="text-base text-slate-700">เนื้อหาทั่วไป</p>
<p class="text-sm text-slate-500">คำอธิบายเพิ่มเติม</p>`,

		forms: `<script lang="ts">
  import Camera from '@lucide/svelte/icons/camera';
  import Eye from '@lucide/svelte/icons/eye';
  import EyeOff from '@lucide/svelte/icons/eye-off';
  import Search from '@lucide/svelte/icons/search';
  import Upload from '@lucide/svelte/icons/upload';
  import { Button, buttonVariants } from '$lib/components/ui/button/index.js';
  import DatePicker from '$lib/components/date-picker.svelte';
  import { DateRangePicker } from '$lib/components/ui/date-picker/index.js';
  import { formatThaiShortDate } from '$lib/utils/date';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { SearchSelect } from '$lib/components/ui/search-select/index.js';
  import { Textarea } from '$lib/components/ui/textarea/index.js';
  import TimePicker from '$lib/components/time-picker.svelte';
  import { QtyStepper } from '$lib/features/distribution';
  import { MasterTagInput, type MasterDataItem } from '$lib/features/master-data';

  const NOTE_MAX = 500;
  let name = $state('');
  let find = $state('');
  let password = $state('');
  let showPassword = $state(false);
  let note = $state('');
  let qty = $state('1');
  let tags = $state<string[]>([]);
  let zone = $state('');
  let date = $state('');
  let time = $state('');
  let range = $state({ from: '', to: '' });
  let fileName = $state('');
  let photoUrl = $state('');

  // ตรวจชนิดไฟล์ในนี้ด้วย เพราะไฟล์ที่ลากมาวางไม่ผ่าน accept
  function pickFile(file?: File) {
    if (file && ['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) fileName = file.name;
  }
  function pickPhoto(file?: File) {
    if (!file?.type.startsWith('image/')) return;
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = URL.createObjectURL(file);
  }
  let items: MasterDataItem[] = [];
  const zones = [{ value: 'a', label: 'โซน A' }];
<${'/script'}>

<div class="space-y-1.5">
  <Label for="name" class="text-sm font-semibold text-slate-700">ชื่อ-นามสกุล</Label>
  <Input id="name" bind:value={name} class="h-11 text-sm focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2" />
</div>

<!-- กรอกผิด -->
<div class="space-y-1.5">
  <Label for="ref" class="text-sm font-semibold text-slate-700">รหัสส่งต่อ</Label>
  <Input id="ref" aria-invalid={true} aria-describedby="ref-msg" class="h-11 text-sm focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 aria-invalid:focus-visible:ring-slate-900" />
  <p id="ref-msg" class="text-xs text-red-600">ไม่พบรหัสนี้ ตรวจสอบแล้วกรอกใหม่</p>
</div>

<!-- ค้นหา -->
<div class="relative">
  <Search class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
  <Input type="search" aria-label="ค้นหา" bind:value={find} placeholder="พิมพ์ชื่อหรือเบอร์โทร" class="h-11 pl-9 text-sm focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2" />
</div>

<!-- รหัสผ่านมีปุ่มตา -->
<div class="relative">
  <Input type={showPassword ? 'text' : 'password'} aria-label="รหัสผ่าน" bind:value={password} class="h-11 pr-12 text-sm focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2" />
  <Button
    variant="ghost"
    size="icon"
    class="absolute top-0 right-0 h-full min-w-11 hover:bg-transparent focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
    aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
    onclick={() => (showPassword = !showPassword)}
  >
    {#if showPassword}<EyeOff class="size-4" />{:else}<Eye class="size-4" />{/if}
  </Button>
</div>

<!-- ข้อความยาว มีตัวนับ -->
<Textarea rows={3} aria-label="หมายเหตุ" maxlength={NOTE_MAX} bind:value={note} class="text-sm focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2" />
<p class="text-right text-xs text-slate-600 tabular-nums">{note.length}/{NOTE_MAX}</p>

<!-- เพิ่มลดจำนวน: max คือจำนวนที่เหลือ -->
<QtyStepper id="qty" label="จำนวนที่แจก" bind:value={qty} max="40" unit="ชุด" />

<!-- เลือกเป็นแท็ก: items มาจากข้อมูลหลัก -->
<div
  class="[&_li]:rounded-lg [&_li]:border-primary [&_li]:bg-primary/10 [&_li]:font-bold [&_li]:text-primary [&_li_button]:rounded-lg [&_li_button]:text-primary [&_li_button:hover]:bg-primary/10 [&_li_button:hover]:text-primary"
>
  <MasterTagInput id="tags" {items} bind:value={tags} placeholder="เลือกหรือพิมพ์เพิ่ม" listLabel="รายการที่เลือก" />
</div>

<!-- เลือกแบบค้นหา: พิมพ์ในช่องแล้วเลือกจากรายการ -->
<Label for="zone" class="text-sm font-semibold text-slate-700">โซน</Label>
<SearchSelect
  items={zones}
  bind:value={zone}
  placeholder="พิมพ์ชื่อโซน"
  emptyText="ไม่พบโซน"
  class="h-11 w-full text-sm focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
  controlProps={{ id: 'zone' }}
/>

<!-- วันที่และเวลา -->
<DatePicker bind:value={date} format={formatThaiShortDate} class="h-11 w-full text-sm focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2" />
<TimePicker bind:value={time} class="h-11 w-full text-sm focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2" />
<DateRangePicker
  from={range.from}
  to={range.to}
  onRangeChange={(next) => (range = next)}
  class="h-11 min-w-0 text-sm [&_svg]:mr-1.5 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
/>

<!-- แนบไฟล์และรูปขนาดใหญ่: คลิกหรือลากมาวาง -->
<label
  ondragover={(e) => e.preventDefault()}
  ondrop={(e) => { e.preventDefault(); pickFile(e.dataTransfer?.files[0]); }}
  class="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-400 px-6 py-8 text-center focus-within:ring-2 focus-within:ring-slate-900 focus-within:ring-offset-2 hover:bg-muted/40"
>
  <Upload class="size-8 text-slate-500" aria-hidden="true" />
  <span class="text-sm font-medium">{fileName || 'ลากไฟล์มาวางที่นี่ หรือคลิกเพื่อเลือกไฟล์'}</span>
  <span class="text-xs text-slate-500">png / jpeg / webp</span>
  <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" onchange={(e) => pickFile(e.currentTarget.files?.[0])} />
</label>

<!-- รูปคนหรือสัตว์เลี้ยง: รูปตัวอย่างคู่กับปุ่ม -->
<div class="flex items-center gap-4">
  <div class="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-border bg-muted/30">
    {#if photoUrl}
      <img src={photoUrl} alt="รูปที่เลือก" class="size-full object-cover" />
    {:else}
      <Camera class="size-6 text-slate-400" aria-hidden="true" />
    {/if}
  </div>
  <div>
    <input id="photo" type="file" accept="image/*" class="peer sr-only" onchange={(e) => pickPhoto(e.currentTarget.files?.[0])} />
    <label for="photo" class={[buttonVariants({ variant: 'outline' }), 'h-11 cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-slate-900 peer-focus-visible:ring-offset-2']}>
      <Camera aria-hidden="true" /> {photoUrl ? 'เปลี่ยนรูป' : 'เลือกรูป'}
    </label>
  </div>
</div>`,

		badges: `<script lang="ts">
  import { ReadinessStatusBadge } from '$lib/features/shelter-readiness';
<${'/script'}>

<ReadinessStatusBadge verdict="ready" />
<ReadinessStatusBadge verdict="conditional_pass" />
<ReadinessStatusBadge verdict="not_ready" />
<ReadinessStatusBadge verdict="pending_improvement" />
<ReadinessStatusBadge />`,

		alerts: `<script lang="ts">
  import * as Alert from '$lib/components/ui/alert/index.js';
  import SystemBanner from '$lib/components/system-banner.svelte';
  import AlertCircle from '@lucide/svelte/icons/alert-circle';
<${'/script'}>

<!-- แจ้งข้อผิดพลาดในหน้า -->
<Alert.Root variant="destructive" class="border-destructive/40 bg-destructive/5">
  <AlertCircle />
  <Alert.Title>บันทึกข้อมูลไม่สำเร็จ</Alert.Title>
  <Alert.Description>ตรวจสอบเน็ตแล้วลองใหม่</Alert.Description>
</Alert.Root>

<!-- แถบเตือนด้านบนของเว็บ -->
<SystemBanner variant="warning" message="เชื่อมต่อฐานข้อมูลไม่ได้" />`,

		cards: `<script lang="ts">
  import * as Card from '$lib/components/ui/card/index.js';
  import Users from '@lucide/svelte/icons/users';
<${'/script'}>

<!-- ใบที่เลือก: border-blue-300 bg-blue-50 ring-2 ring-blue-500/20 -->
<!-- ใบอื่น: border-slate-200/80 bg-white -->
<Card.Root class="gap-2 border-blue-300 bg-blue-50 p-4 shadow-2xs ring-2 ring-blue-500/20">
  <div class="flex items-center justify-between gap-2">
    <h3 class="text-sm font-semibold text-blue-900">ทั้งหมด</h3>
    <span class="flex size-7 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
      <Users class="size-4" aria-hidden="true" />
    </span>
  </div>
  <div>
    <p class="text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
      128 <span class="text-xs font-normal text-slate-500">คน</span>
    </p>
    <p class="text-xs text-slate-500">ผู้พักพิงในศูนย์</p>
  </div>
</Card.Root>`,

		tables: `<script lang="ts">
  import Eye from '@lucide/svelte/icons/eye';
  import Search from '@lucide/svelte/icons/search';
  import { Button } from '$lib/components/ui/button/index.js';
  import { DateRangePicker } from '$lib/components/ui/date-picker/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import * as Select from '$lib/components/ui/select/index.js';
  import * as Table from '$lib/components/ui/table/index.js';
  import * as Tabs from '$lib/components/ui/tabs/index.js';
  import PaginationControls from '$lib/components/pagination-controls.svelte';
  import { TicketStatusBadge } from '$lib/features/distribution';
  import { formatThaiShortDate } from '$lib/utils/date';

  // tickets = ข้อมูลจาก query ของหน้า, statuses / types / places = [{ value, label }]
  // มาตรฐาน: 10 รายการต่อหน้า
  const PAGE_SIZE = 10;
  const EMPTY = { text: '', status: '', from: '', to: '' };
  let filter = $state({ ...EMPTY });
  // ใช้ applied กรองรายการ ค่าจะเปลี่ยนเมื่อกดปุ่มค้นหา
  let applied = $state({ ...EMPTY });
  let page = $state(1);

  const found = $derived(
    tickets.filter((r) => {
      const text = applied.text.trim().toLowerCase();
      return (
        (r.no.toLowerCase().includes(text) || r.by.toLowerCase().includes(text)) &&
        (!applied.status || r.status === applied.status) &&
        (!applied.from || r.at >= applied.from) &&
        (!applied.to || r.at <= applied.to)
      );
    })
  );
  const start = $derived((page - 1) * PAGE_SIZE);
  const rows = $derived(found.slice(start, start + PAGE_SIZE));

  // ปุ่มสลับมุมมอง: รายการชุดเดิมหลังกรอง จัดกลุ่มใหม่ตามจุดหมาย
  const VIEW_TAB =
    'min-h-9 px-4 font-semibold text-slate-700 data-[state=inactive]:hover:bg-slate-100 data-[state=inactive]:hover:text-slate-900 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-xs focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2';
  let view = $state('ticket');
  const byPlace = $derived(
    places
      .map(({ value }) => ({ place: value, rows: found.filter((r) => r.place === value) }))
      .filter((group) => group.rows.length > 0)
  );

  function search(event: SubmitEvent) {
    event.preventDefault();
    applied = { ...filter };
    page = 1;
  }

  function clear() {
    filter = { ...EMPTY };
    applied = { ...EMPTY };
    page = 1;
  }
<${'/script'}>

<Tabs.Root bind:value={view} class="gap-4">
  <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
    <h3 class="text-base font-bold text-slate-900">ตั๋วเบิก</h3>
    <Tabs.List
      class="h-11 w-full gap-1 border border-slate-200 bg-white p-1 shadow-2xs sm:w-auto"
      aria-label="มุมมองรายการตั๋ว"
    >
      <Tabs.Trigger value="ticket" class={VIEW_TAB}>ตามตั๋ว</Tabs.Trigger>
      <Tabs.Trigger value="place" class={VIEW_TAB}>แยกตามจุดหมาย</Tabs.Trigger>
    </Tabs.List>
  </div>
  <form onsubmit={search} role="search" aria-label="ค้นหาและกรองตั๋ว" class="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
    <div class="flex flex-col gap-4 xl:flex-row xl:items-end">
      <div class="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-[1fr_12rem_16rem]">
        <div class="min-w-0 space-y-1.5 sm:col-span-2 xl:col-span-1">
          <Label for="ff-text" class="text-sm font-semibold text-slate-700">คำค้นหา</Label>
          <div class="relative">
            <Search
              class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-500"
              aria-hidden="true"
            />
            <Input
              type="search"
              id="ff-text"
              bind:value={filter.text}
              placeholder="ค้นหาเลขที่ตั๋วหรือผู้ร้องขอ"
              autocomplete="off"
              class="h-11 pl-9 text-sm focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
            />
          </div>
        </div>
        <div class="min-w-0 space-y-1.5">
          <Label for="ff-status" class="text-sm font-semibold text-slate-700">สถานะ</Label>
          <Select.Root type="single" bind:value={filter.status}>
            <Select.Trigger id="ff-status" class="w-full data-[size=default]:h-11 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2">
              {statuses.find((o) => o.value === filter.status)?.label ?? 'ทุกสถานะ'}
            </Select.Trigger>
            <Select.Content>
              <Select.Item value="" label="ทุกสถานะ" />
              {#each statuses as option (option.value)}
                <Select.Item value={option.value} label={option.label} />
              {/each}
            </Select.Content>
          </Select.Root>
        </div>
        <div class="min-w-0 space-y-1.5">
          <Label for="ff-range" class="text-sm font-semibold text-slate-700">วันที่สร้าง</Label>
          <DateRangePicker
            id="ff-range"
            ariaLabel="วันที่สร้าง"
            from={filter.from}
            to={filter.to}
            onRangeChange={(next) => (filter = { ...filter, ...next })}
            class="h-11 min-w-0 bg-white text-sm [&_svg]:mr-1.5 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
          />
        </div>
      </div>
      <div class="flex flex-col gap-2 sm:flex-row-reverse">
        <Button type="submit" class="h-11 w-full sm:w-auto focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2">ค้นหา</Button>
        <Button type="button" variant="outline" class="h-11 w-full sm:w-auto focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2" onclick={clear}>
          ล้างตัวกรอง
        </Button>
      </div>
    </div>
  </form>
  {#if found.length === 0}
    <p class="rounded-xl border border-dashed border-border bg-white py-16 text-center text-sm text-slate-500" role="status">ไม่พบรายการ</p>
  {:else}
    <Tabs.Content value="ticket" class="space-y-4">
      <Table.Root containerClass="rounded-xl border border-slate-200/80 bg-white shadow-2xs">
        <Table.Header class="bg-slate-50">
          <Table.Row class="hover:bg-transparent">
            <Table.Head class="px-4 text-xs font-semibold text-slate-600">เลขที่ตั๋ว</Table.Head>
            <Table.Head class="px-4 text-xs font-semibold text-slate-600">ผู้ร้องขอ</Table.Head>
            <Table.Head class="px-4 text-xs font-semibold text-slate-600">ประเภท</Table.Head>
            <Table.Head class="px-4 text-xs font-semibold text-slate-600">จุดหมาย</Table.Head>
            <Table.Head class="px-4 text-xs font-semibold text-slate-600">จำนวน</Table.Head>
            <Table.Head class="px-4 text-xs font-semibold text-slate-600">สถานะ</Table.Head>
            <Table.Head class="px-4 text-xs font-semibold text-slate-600">วันที่สร้าง</Table.Head>
            <Table.Head class="px-4 text-xs font-semibold text-slate-600">จัดการ</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each rows as row (row.no)}
            <Table.Row>
              <Table.Cell class="px-4 font-semibold text-slate-900">{row.no}</Table.Cell>
              <Table.Cell class="px-4">{row.by}</Table.Cell>
              <Table.Cell class="px-4">{types.find((o) => o.value === row.type)?.label}</Table.Cell>
              <Table.Cell class="px-4">{row.place}</Table.Cell>
              <Table.Cell class="px-4 tabular-nums">{row.qty.toLocaleString('th-TH')}</Table.Cell>
              <Table.Cell class="px-4"><TicketStatusBadge status={row.status} /></Table.Cell>
              <Table.Cell class="px-4 tabular-nums">{formatThaiShortDate(row.at)}</Table.Cell>
              <Table.Cell class="px-4">
                <Button variant="outline" class="h-9 gap-1.5 rounded-lg border-slate-200 px-3 font-semibold text-slate-700 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2">
                  <Eye class="size-3.5" />
                  <span>ดูรายละเอียด</span>
                </Button>
              </Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
      <div class="space-y-2">
        <PaginationControls
          bind:page={page}
          count={found.length}
          perPage={PAGE_SIZE}
          class="min-h-11 min-w-10 px-0 sm:min-w-11 sm:px-2.5 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
        />
        <p class="text-center text-sm text-slate-500 tabular-nums">
          ทั้งหมด {found.length.toLocaleString('th-TH')} รายการ
        </p>
      </div>
    </Tabs.Content>
    <Tabs.Content value="place" class="space-y-4">
      <Table.Root containerClass="rounded-xl border border-slate-200/80 bg-white shadow-2xs">
        <Table.Header class="bg-slate-50">
          <Table.Row class="hover:bg-transparent">
            <Table.Head class="px-4 text-xs font-semibold text-slate-600">จุดหมาย</Table.Head>
            <Table.Head class="px-4 text-xs font-semibold text-slate-600">จำนวนตั๋ว</Table.Head>
            <Table.Head class="px-4 text-xs font-semibold text-slate-600">ยังไม่เสร็จ</Table.Head>
            <Table.Head class="px-4 text-xs font-semibold text-slate-600">เลขที่ตั๋ว</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each byPlace as group (group.place)}
            <Table.Row>
              <Table.Cell class="px-4 font-semibold text-slate-900">{group.place}</Table.Cell>
              <Table.Cell class="px-4 tabular-nums">{group.rows.length}</Table.Cell>
              <Table.Cell class="px-4 tabular-nums">{group.rows.filter((r) => !['COMPLETED', 'CANCELLED'].includes(r.status)).length}</Table.Cell>
              <Table.Cell class="px-4">{group.rows.map((r) => r.no).join(', ')}</Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
      <p class="text-center text-sm text-slate-500 tabular-nums">
        ทั้งหมด {byPlace.length.toLocaleString('th-TH')} จุดหมาย
      </p>
    </Tabs.Content>
  {/if}
</Tabs.Root>`,

		dialogs: `<script lang="ts">
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Dialog from '$lib/components/ui/dialog/index.js';
  import { toast } from 'svelte-sonner';

  let open = $state(false);
<${'/script'}>

<Dialog.Root bind:open={open}>
  <Dialog.Trigger>
    {#snippet child({ props })}
      <Button variant="outline" class="h-11 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2" {...props}>เปิดหน้าต่าง</Button>
    {/snippet}
  </Dialog.Trigger>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>บันทึกการแก้ไข?</Dialog.Title>
      <Dialog.Description>ข้อมูลใหม่จะแทนที่ข้อมูลเดิมของศูนย์นี้</Dialog.Description>
    </Dialog.Header>
    <Dialog.Footer>
      <Button variant="outline" class="h-11 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2" onclick={() => (open = false)}>ยกเลิก</Button>
      <Button
        class="h-11 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
        onclick={() => {
          open = false;
          toast.success('บันทึกแล้ว');
        }}>บันทึก</Button
      >
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>`,

		navigation: `<script lang="ts">
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Tabs from '$lib/components/ui/tabs/index.js';
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import ClipboardList from '@lucide/svelte/icons/clipboard-list';
  import Plus from '@lucide/svelte/icons/plus';
  import UserPlus from '@lucide/svelte/icons/user-plus';
  import StaffPageShell from '$lib/components/staff-page-shell.svelte';
<${'/script'}>

<!-- หัวหน้าเพจ แบบที่ 1: ส่วนลงทะเบียน -->
<header class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
  <div class="flex items-center gap-3">
    <Button
      href="/portal"
      variant="outline"
      size="icon"
      class="size-11 shrink-0 rounded-full bg-white shadow-2xs focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
      aria-label="ย้อนกลับ"
    >
      <ArrowLeft />
    </Button>
    <div>
      <div class="flex items-center gap-2">
        <ClipboardList class="size-6 shrink-0 text-domain-registration" aria-hidden="true" />
        <h1 class="text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">ทะเบียนผู้พักพิง</h1>
      </div>
      <p class="mt-0.5 text-sm text-slate-500">รับรายงานตัวและลงทะเบียนหน้างาน</p>
    </div>
  </div>
  <Button class="h-11 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"><UserPlus /> ลงทะเบียน</Button>
</header>

<!-- หัวหน้าเพจ แบบที่ 2: หน้าหลังบ้านอื่น -->
<StaffPageShell title="จัดการผู้ใช้งานและสิทธิ์" description="เพิ่ม แก้ไข และกำหนดสิทธิ์ผู้ใช้งาน">
  {#snippet actions()}
    <Button class="h-11 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"><Plus /> เพิ่มผู้ใช้ใหม่</Button>
  {/snippet}
  <!-- เนื้อหาหน้า -->
</StaffPageShell>

<!-- แท็บ -->
<Tabs.Root value="overview">
  <Tabs.List class="h-auto w-full justify-start gap-1 overflow-x-auto rounded-none border-b border-border bg-transparent p-0">
    <Tabs.Trigger value="overview" class="h-auto flex-none gap-1.5 rounded-none border-0 border-b-2 border-transparent bg-transparent px-3 pb-2.5 text-sm font-medium text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:font-bold data-[state=active]:text-foreground data-[state=active]:shadow-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:ring-inset">ภาพรวม</Tabs.Trigger>
    <Tabs.Trigger value="people" class="h-auto flex-none gap-1.5 rounded-none border-0 border-b-2 border-transparent bg-transparent px-3 pb-2.5 text-sm font-medium text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:font-bold data-[state=active]:text-foreground data-[state=active]:shadow-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:ring-inset">ผู้พักพิง</Tabs.Trigger>
  </Tabs.List>
</Tabs.Root>

<!-- ปุ่ม -->
<Button class="h-11 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2">ปุ่มหลัก</Button>
<Button variant="outline" class="h-11 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2">ปุ่มรอง</Button>
<Button variant="destructive" class="h-11 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2">ลบ</Button>`,

		folderTabs: `<script lang="ts">
  import FolderTabs from '$lib/components/folder-tabs.svelte';
  import { TAB_TONE_CLASS, type FolderTab } from '$lib/components/folder-tabs';
  import Heart from '@lucide/svelte/icons/heart';
  import User from '@lucide/svelte/icons/user';

  type TabId = 'general' | 'health';
  let active = $state<TabId>('general');

  const tabs = $derived<FolderTab<TabId>[]>([
    { id: 'general', domId: 'tab-general', panelId: active === 'general' ? 'panel-general' : undefined, label: 'ข้อมูลทั่วไป', short: 'ทั่วไป', icon: User, tone: 'sky' },
    // status: จุดส้ม = ยังไม่บันทึก (dirty), ไอคอนแดง = ต้องแก้ไข (invalid)
    { id: 'health', domId: 'tab-health', panelId: active === 'health' ? 'panel-health' : undefined, label: 'ข้อมูลสุขภาพ', short: 'สุขภาพ', icon: Heart, tone: 'rose', status: { kind: 'dirty', label: 'มีการแก้ไขที่ยังไม่บันทึก' } }
  ]);
  const current = $derived(tabs.find((tab) => tab.id === active)!);
<${'/script'}>

<FolderTabs {tabs} {active} ariaLabel="หมวดข้อมูลผู้พักพิง" onSelect={(id) => (active = id)} />
<div
  role="tabpanel"
  id="panel-{active}"
  aria-labelledby={current.domId}
  class="rounded-2xl p-3 min-[641px]:rounded-t-none min-[641px]:p-5 {TAB_TONE_CLASS[current.tone].panel}"
>
  <!-- เนื้อหาของแท็บ -->
</div>`
	};
</script>

<svelte:head>
	<title>Civic Light Design System & Architecture Guide | SmartShelter</title>
</svelte:head>

<div class="min-h-screen bg-[#F8FAFC] py-10 text-slate-900 antialiased sm:py-16">
	<div class="mx-auto max-w-7xl space-y-12 px-4 sm:space-y-16 sm:px-6 lg:px-8">
		<!-- 🏛️ HEADER HERO BANNER -->
		<div
			class="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_3px_0_rgba(15,23,42,0.03)] sm:p-10"
		>
			<div class="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
				<div class="space-y-3">
					<h1 class="text-3xl font-extrabold tracking-tight text-[#0A2647] sm:text-4xl">
						Design System
					</h1>
					<p class="max-w-3xl text-base text-slate-600">
						รวมแบบที่ทุกหน้าในเว็บต้องใช้เหมือนกัน เช่น การ์ด ปุ่ม สี และฟอร์ม ดูตัวอย่างแล้วกด View
						Code เพื่อนำโค้ดไปใช้
					</p>
				</div>
			</div>
		</div>

		<!-- ♿ 1. ACCESSIBILITY (A11Y) & INCLUSIVE DESIGN STANDARD -->
		<section
			class="space-y-6 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs sm:p-10"
		>
			<div
				class="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center"
			>
				<div>
					<div class="flex items-center gap-2">
						<Accessibility class="h-5 w-5 text-[#0A2647]" />
						<h2 class="text-xl font-bold text-slate-900">1. กดง่าย อ่านออก ใช้คีย์บอร์ดได้</h2>
					</div>
					<p class="mt-0.5 text-xs text-slate-500">ทุกหน้าต้องทำตาม 3 ข้อนี้</p>
				</div>
				<div class="flex items-center gap-2">
					<Button variant="outline" class="h-11 {FOCUS_RING}" onclick={() => toggleCode('a11y')}>
						<Code />
						<span>{showCode.a11y ? 'Hide Code' : 'View Code'}</span>
					</Button>
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => copySnippet(SNIPPETS.a11y, 'a11y Snippet')}
					>
						<Copy />
						<span>Copy</span>
					</Button>
				</div>
			</div>

			{#if showCode.a11y}
				<div
					class="overflow-x-auto rounded-xl border border-slate-800 bg-[#0B1120] p-4 font-mono text-xs text-slate-300"
				>
					<pre>{SNIPPETS.a11y}</pre>
				</div>
			{/if}

			<div class="grid grid-cols-1 gap-6 md:grid-cols-3">
				<!-- Touch Target Spec Card -->
				<div class="space-y-3">
					<h3 class="text-sm font-bold text-slate-900">ขนาดปุ่ม</h3>
					<p class="text-sm text-slate-600">
						ปุ่มทั่วไปสูง <code class="font-mono text-xs text-slate-500">h-11</code>
						ใส่ถุงมือก็กดโดน ยกเว้นปุ่มในตารางใช้
						<code class="font-mono text-xs text-slate-500">h-9</code>
					</p>
					<div class="flex flex-wrap items-center gap-3 pt-2">
						<Button class="h-11 {FOCUS_RING}">ปุ่มหลัก</Button>
						<Button variant="outline" class="h-11 {FOCUS_RING}">ปุ่มรอง</Button>
						<Button
							variant="outline"
							class="h-9 gap-1.5 rounded-lg border-slate-200 px-3 font-semibold text-slate-700 {FOCUS_RING}"
						>
							<Eye class="size-3.5" />
							<span>ในตาราง</span>
						</Button>
					</div>
				</div>

				<!-- Contrast & Multi-modal Indicator -->
				<div class="space-y-3">
					<h3 class="text-sm font-bold text-slate-900">ป้ายสถานะ</h3>
					<p class="text-sm text-slate-600">มีไอคอนและคำกำกับเสมอ ไม่ใช้สีอย่างเดียว</p>
					<div class="flex flex-wrap items-center gap-2 pt-1">
						<ReadinessStatusBadge verdict="ready" />
						<ReadinessStatusBadge verdict="not_ready" />
					</div>
				</div>

				<!-- Focus Ring & Keyboard Navigation -->
				<div class="space-y-3">
					<h3 class="text-sm font-bold text-slate-900">กรอบตอนใช้คีย์บอร์ด</h3>
					<p class="text-sm text-slate-600">กด Tab แล้วต้องเห็นกรอบเข้มรอบปุ่มที่เลือกอยู่</p>
					<p class="text-sm text-slate-600">
						ปุ่มและช่องกรอกกลางยังไม่มีกรอบนี้ให้ ต้องใส่ class เอง
						<code class="font-mono text-xs break-words text-slate-500"
							>focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2</code
						>
					</p>
					<div class="pt-1">
						<Button
							variant="outline"
							class="h-11 whitespace-normal focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
						>
							ลองกด Tab มาที่ปุ่มนี้
						</Button>
					</div>
				</div>
			</div>
		</section>

		<!-- ⏳ 2. UI STATES & EDGE CASES (EMPTY, LOADING, ERROR, DISABLED) -->
		<section
			class="space-y-6 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs sm:p-10"
		>
			<div
				class="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center"
			>
				<div>
					<div class="flex items-center gap-2">
						<Layers class="h-5 w-5 text-[#0A2647]" />
						<h2 class="text-xl font-bold text-slate-900">2. หน้าจอตอนยังไม่มีข้อมูล</h2>
					</div>
					<p class="mt-0.5 text-xs text-slate-500">อย่าปล่อยให้จอว่าง ทุกหน้าต้องมีครบ 3 แบบนี้</p>
				</div>
				<div class="flex items-center gap-2">
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => toggleCode('uistates')}
					>
						<Code />
						<span>{showCode.uistates ? 'Hide Code' : 'View Code'}</span>
					</Button>
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => copySnippet(SNIPPETS.uistates, 'UI States Snippet')}
					>
						<Copy />
						<span>Copy</span>
					</Button>
				</div>
			</div>

			{#if showCode.uistates}
				<div
					class="overflow-x-auto rounded-xl border border-slate-800 bg-[#0B1120] p-4 font-mono text-xs text-slate-300"
				>
					<pre>{SNIPPETS.uistates}</pre>
				</div>
			{/if}

			<div class="grid grid-cols-1 gap-6 md:grid-cols-2">
				<!-- 1. Empty State Card -->
				<div class="flex flex-col gap-3">
					<div>
						<h3 class="text-sm font-bold text-slate-900">ไม่มีข้อมูล</h3>
						<p class="text-sm text-slate-600">บอกว่าว่างเพราะอะไร และทำอะไรต่อได้</p>
					</div>
					<Card.Root class="flex-1 justify-between border-dashed text-center shadow-2xs">
						<Card.Content class="space-y-2">
							<div
								class="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400"
							>
								<Inbox class="h-5 w-5" />
							</div>
							<h4 class="text-sm font-bold text-slate-900">ยังไม่มีรายชื่อผู้พักพิงในโซนนี้</h4>
							<p class="text-sm leading-relaxed text-slate-600">
								เมื่อมีคนมาถึง กดปุ่มด้านล่างเพื่อลงทะเบียน
							</p>
						</Card.Content>
						<Card.Content>
							<Button class="h-11 w-full whitespace-normal {FOCUS_RING}"
								>+ เริ่มลงทะเบียนคนแรก</Button
							>
						</Card.Content>
					</Card.Root>
				</div>

				<!-- 2. Loading State -->
				<div class="flex flex-col gap-3">
					<div>
						<h3 class="text-sm font-bold text-slate-900">กำลังโหลด</h3>
						<p class="text-sm text-slate-600">แสดงวงหมุนระหว่างรอ</p>
					</div>
					<LoadingScreen />
				</div>

				<!-- 3. Load Error State: full width, as it sits on a real page -->
				<div class="flex flex-col gap-3 md:col-span-full">
					<div>
						<h3 class="text-sm font-bold text-slate-900">โหลดไม่สำเร็จ</h3>
						<p class="text-sm text-slate-600">บอกว่าโหลดข้อมูลอะไรไม่ได้ และมีปุ่มลองใหม่</p>
					</div>
					<Alert.Root variant="destructive" class="md:has-[>svg]:grid-cols-[auto_1fr_auto]">
						<AlertCircle />
						<Alert.Title>เกิดข้อผิดพลาด</Alert.Title>
						<Alert.Description>ไม่สามารถโหลดข้อมูลภาพรวมได้ กรุณาลองใหม่อีกครั้ง</Alert.Description>
						<Button
							variant="outline"
							class="col-span-full mt-2 h-11 w-full gap-2 md:col-span-1 md:col-start-3 md:row-span-2 md:row-start-1 md:mt-0 md:w-auto md:self-center {FOCUS_RING}"
							disabled={sampleRetrying}
							onclick={retrySample}
						>
							<RotateCw class={sampleRetrying ? 'animate-spin' : ''} aria-hidden="true" />
							ลองใหม่
						</Button>
					</Alert.Root>
				</div>
			</div>
		</section>

		<!-- 📱 3. RESPONSIVE BREAKPOINTS & STACKING MATRIX -->
		<section
			class="space-y-6 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs sm:p-10"
		>
			<div
				class="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center"
			>
				<div>
					<div class="flex items-center gap-2">
						<Smartphone class="h-5 w-5 text-[#0A2647]" />
						<h2 class="text-xl font-bold text-slate-900">3. ขนาดหน้าจอ</h2>
					</div>
					<p class="mt-0.5 text-xs text-slate-500">จอยิ่งกว้าง ยิ่งวางข้อมูลข้างกันได้มากขึ้น</p>
				</div>
				<div class="flex items-center gap-2">
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => toggleCode('responsive')}
					>
						<Code />
						<span>{showCode.responsive ? 'Hide Code' : 'View Code'}</span>
					</Button>
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => copySnippet(SNIPPETS.responsive, 'Responsive Snippet')}
					>
						<Copy />
						<span>Copy</span>
					</Button>
				</div>
			</div>

			{#if showCode.responsive}
				<div
					class="overflow-x-auto rounded-xl border border-slate-800 bg-[#0B1120] p-4 font-mono text-xs text-slate-300"
				>
					<pre>{SNIPPETS.responsive}</pre>
				</div>
			{/if}

			<div class="space-y-6">
				<!-- Screen sizes -->
				<dl class="divide-y divide-slate-100 text-sm">
					<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
						<dt class="font-semibold text-slate-900">มือถือ</dt>
						<dd class="text-slate-600 tabular-nums">น้อยกว่า 640px</dd>
					</div>
					<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
						<dt class="font-semibold text-slate-900">แท็บเล็ตแนวตั้ง</dt>
						<dd class="text-slate-600 tabular-nums">640–1023px</dd>
					</div>
					<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
						<dt class="font-semibold text-slate-900">แท็บเล็ตแนวนอน</dt>
						<dd class="text-slate-600 tabular-nums">1024–1279px</dd>
					</div>
					<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
						<dt class="font-semibold text-slate-900">คอมพิวเตอร์</dt>
						<dd class="text-slate-600 tabular-nums">1280px ขึ้นไป</dd>
					</div>
				</dl>

				<!-- Interactive Viewport Simulator -->
				<div class="space-y-4 rounded-xl border border-slate-200/90 bg-slate-50/60 p-5 sm:p-6">
					<div class="space-y-3">
						<div class="space-y-0.5">
							<h3 class="text-sm font-bold text-slate-900">ลองดูแต่ละขนาดจอ</h3>
							<p class="text-sm text-slate-600">{deviceNotes[responsivePreviewMode]}</p>
						</div>

						<!-- Device Switcher -->
						<Tabs.Root
							class="min-w-0"
							value={responsivePreviewMode}
							onValueChange={(v) => (responsivePreviewMode = v as typeof responsivePreviewMode)}
						>
							<Tabs.List
								class="h-auto w-full justify-start gap-1 overflow-x-auto rounded-none border-b border-border bg-transparent p-0"
							>
								<Tabs.Trigger
									value="mobile"
									class="h-auto flex-none gap-1.5 rounded-none border-0 border-b-2 border-transparent bg-transparent px-3 pb-2.5 text-sm font-medium text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:font-bold data-[state=active]:text-foreground data-[state=active]:shadow-none {FOCUS_RING} focus-visible:ring-inset"
								>
									<Smartphone />
									<span>มือถือ</span>
								</Tabs.Trigger>
								<Tabs.Trigger
									value="tablet-portrait"
									class="h-auto flex-none gap-1.5 rounded-none border-0 border-b-2 border-transparent bg-transparent px-3 pb-2.5 text-sm font-medium text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:font-bold data-[state=active]:text-foreground data-[state=active]:shadow-none {FOCUS_RING} focus-visible:ring-inset"
								>
									<Tablet />
									<span>แท็บเล็ตแนวตั้ง</span>
								</Tabs.Trigger>
								<Tabs.Trigger
									value="tablet-landscape"
									class="h-auto flex-none gap-1.5 rounded-none border-0 border-b-2 border-transparent bg-transparent px-3 pb-2.5 text-sm font-medium text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:font-bold data-[state=active]:text-foreground data-[state=active]:shadow-none {FOCUS_RING} focus-visible:ring-inset"
								>
									<Laptop />
									<span>แท็บเล็ตแนวนอน</span>
								</Tabs.Trigger>
								<Tabs.Trigger
									value="desktop"
									class="h-auto flex-none gap-1.5 rounded-none border-0 border-b-2 border-transparent bg-transparent px-3 pb-2.5 text-sm font-medium text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:font-bold data-[state=active]:text-foreground data-[state=active]:shadow-none {FOCUS_RING} focus-visible:ring-inset"
								>
									<Monitor />
									<span>คอมพิวเตอร์</span>
								</Tabs.Trigger>
							</Tabs.List>
						</Tabs.Root>
					</div>

					<!-- Simulated Frame Box -->
					<div class="flex justify-center transition-all duration-300">
						<div
							class="w-full space-y-4 rounded-xl border border-slate-300/80 bg-white p-4 shadow-md transition-all duration-300 sm:p-5 {responsivePreviewMode ===
							'mobile'
								? 'max-w-[375px]'
								: responsivePreviewMode === 'tablet-portrait'
									? 'max-w-[768px]'
									: responsivePreviewMode === 'tablet-landscape'
										? 'max-w-[1024px]'
										: 'max-w-full'}"
						>
							<!-- Top Status Header -->
							<div class="flex items-center justify-between border-b border-slate-100 pb-3">
								<div class="flex items-center gap-2">
									<div
										class="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0A2647] text-xs font-bold text-white"
									>
										T1
									</div>
									<div>
										<div class="text-xs font-bold text-slate-900">
											ศูนย์โรงเรียนเทศบาล 1 (ช้างคลาน)
										</div>
									</div>
								</div>
								<Badge variant="outline" class="border-emerald-200 bg-emerald-50 text-emerald-800">
									<span class="h-1.5 w-1.5 rounded-full bg-emerald-600"></span>
									ออนไลน์
								</Badge>
							</div>

							<!-- Responsive Telemetry Grid -->
							<div
								class="grid gap-3 transition-all {responsivePreviewMode === 'mobile'
									? 'grid-cols-1'
									: responsivePreviewMode === 'tablet-portrait'
										? 'grid-cols-2'
										: responsivePreviewMode === 'tablet-landscape'
											? 'grid-cols-3'
											: 'grid-cols-4'}"
							>
								<Card.Root class="gap-0 p-3 shadow-2xs">
									<div class="text-xs font-semibold text-slate-500">ยอดผู้พักพิง</div>
									<div class="text-xl font-bold text-slate-900">
										<span class="tabular-nums">412</span> คน
									</div>
								</Card.Root>
								<Card.Root class="gap-0 p-3 shadow-2xs">
									<div class="text-xs font-semibold text-slate-500">เตียงว่าง</div>
									<div class="text-xl font-bold text-emerald-700">
										<span class="tabular-nums">88</span> เตียง
									</div>
								</Card.Root>
								{#if responsivePreviewMode !== 'mobile'}
									<Card.Root class="gap-0 p-3 shadow-2xs">
										<div class="text-xs font-semibold text-slate-500">กลุ่มเปราะบาง</div>
										<div class="text-xl font-bold text-amber-700">
											<span class="tabular-nums">64</span> คน
										</div>
									</Card.Root>
								{/if}
								{#if responsivePreviewMode === 'desktop'}
									<Card.Root class="gap-0 p-3 shadow-2xs">
										<div class="text-xs font-semibold text-slate-500">ถุงยังชีพคงเหลือ</div>
										<div class="text-xl font-bold text-blue-700">
											<span class="tabular-nums">1,250</span> ชุด
										</div>
									</Card.Root>
								{/if}
							</div>

							<!-- Layout Content Area: Split View for Tablet Landscape / Desktop vs Stacked for Mobile / Tablet Portrait -->
							{#if responsivePreviewMode === 'tablet-landscape' || responsivePreviewMode === 'desktop'}
								<!-- Tablet Landscape: Master-Detail Split View -->
								<div class="grid grid-cols-12 gap-4">
									<!-- Left Master List (5 cols) -->
									<Card.Root class="col-span-5 gap-2 p-3 shadow-2xs">
										<div class="text-xs font-bold text-slate-700">รายชื่อผู้พักพิง</div>
										<div class="space-y-1.5">
											<div
												class="flex items-center justify-between rounded-lg border border-[#0A2647]/20 bg-[#0A2647]/5 p-2.5"
											>
												<div>
													<div class="text-xs font-bold text-[#0A2647]">นายสมชาย ใจดี</div>
													<div class="text-xs text-slate-500">เต็นท์ A-12 • คัดกรอง: ปกติ</div>
												</div>
												<ChevronRight class="h-3.5 w-3.5 text-[#0A2647]" />
											</div>
											<div
												class="flex items-center justify-between rounded-lg border border-slate-100 p-2.5 hover:bg-slate-50"
											>
												<div>
													<div class="text-xs font-bold text-slate-800">
														นางกัญญารัตน์ สุขสวัสดิ์
													</div>
													<div class="text-xs text-slate-500">เต็นท์ M-02 • ผู้ป่วยติดเตียง</div>
												</div>
												<ChevronRight class="h-3.5 w-3.5 text-slate-400" />
											</div>
										</div>
									</Card.Root>

									<!-- Right Detail Card (7 cols) -->
									<Card.Root class="col-span-7 gap-3 p-4 shadow-2xs">
										<div class="flex items-center justify-between border-b border-slate-100 pb-2">
											<div>
												<h4 class="text-xs font-bold text-slate-900">
													ข้อมูลผู้พักพิง: นายสมชาย ใจดี
												</h4>
												<p class="text-xs text-slate-500 tabular-nums">
													เลขบัตร: 1-5099-00123-45-6
												</p>
											</div>
											<Badge
												variant="outline"
												class="border-emerald-200 bg-emerald-50 text-emerald-700"
											>
												ตรวจคัดกรองแล้ว
											</Badge>
										</div>

										<div class="grid grid-cols-2 gap-3 text-xs">
											<div class="rounded bg-slate-50 p-2">
												<span class="block text-xs text-slate-400">โซนพักอาศัย</span>
												<span class="font-bold text-slate-800">เต็นท์ โซน A (A-12)</span>
											</div>
											<div class="rounded bg-slate-50 p-2">
												<span class="block text-xs text-slate-400">สิทธิการรับเสบียง</span>
												<span class="font-bold text-emerald-700">รับแล้ว (1 ชุด/วัน)</span>
											</div>
										</div>

										<div class="flex items-center gap-2 pt-1">
											<Button class="h-11 {FOCUS_RING}">จ่ายสิ่งของเพิ่ม</Button>
											<Button variant="outline" class="h-11 {FOCUS_RING}">พิมพ์บัตร</Button>
										</div>
									</Card.Root>
								</div>
							{:else if responsivePreviewMode === 'tablet-portrait'}
								<!-- Tablet Portrait: 2-Column Form with h-11 Touch Targets -->
								<Card.Root class="gap-3 p-4 shadow-2xs">
									<div class="flex items-center justify-between">
										<div class="text-xs font-bold text-slate-900">ฟอร์มคัดกรอง</div>
									</div>
									<div class="grid grid-cols-2 gap-3">
										<div class="space-y-1">
											<Label for="sim-name" class="text-sm font-semibold text-slate-700"
												>ชื่อ-นามสกุล</Label
											>
											<Input
												id="sim-name"
												type="text"
												value="นายสมชาย ใจดี"
												class="h-11 text-sm {FOCUS_RING}"
											/>
										</div>
										<div class="space-y-1">
											<Label for="sim-cid" class="text-sm font-semibold text-slate-700"
												>เลขบัตร ปชช.</Label
											>
											<Input
												id="sim-cid"
												type="text"
												value="1-5099-00123-45-6"
												class="h-11 text-sm tabular-nums {FOCUS_RING}"
											/>
										</div>
									</div>
									<div class="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
										<Button variant="outline" class="h-11 w-full {FOCUS_RING}"
											>สแกนบัตรประชาชน</Button
										>
										<Button class="h-11 w-full {FOCUS_RING}">+ บันทึกรับเข้าเต็นท์</Button>
									</div>
								</Card.Root>
							{:else}
								<!-- Mobile: 1-Column Stack with Full-Width 44px Button -->
								<Card.Root class="gap-3 p-3 shadow-2xs">
									<div class="text-xs font-bold text-slate-900">ผู้พักพิงล่าสุด: นายสมชาย ใจดี</div>
									<div class="space-y-1 rounded bg-slate-50 p-2.5 text-xs text-slate-600">
										<div>เลขบัตร: <span class="tabular-nums">1-5099-00123-45-6</span></div>
										<div>เต็นท์: โซน A (A-12) • คัดกรอง: ปกติ</div>
									</div>
									<Button class="h-11 w-full {FOCUS_RING}">+ ลงทะเบียนผู้พักพิงใหม่</Button>
								</Card.Root>
							{/if}
						</div>
					</div>
				</div>
			</div>
		</section>

		<!-- ✨ 4. MOTION & MICRO-INTERACTIONS SYSTEM -->
		<section
			class="space-y-6 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs sm:p-10"
		>
			<div
				class="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center"
			>
				<div>
					<div class="flex items-center gap-2">
						<MousePointerClick class="h-5 w-5 text-[#0A2647]" />
						<h2 class="text-xl font-bold text-slate-900">4. การเคลื่อนไหว</h2>
					</div>
					<p class="mt-0.5 text-xs text-slate-500">ขยับสั้น ๆ พอให้รู้ว่ากดติดแล้ว</p>
				</div>
				<div class="flex items-center gap-2">
					<Button variant="outline" class="h-11 {FOCUS_RING}" onclick={() => toggleCode('motion')}>
						<Code />
						<span>{showCode.motion ? 'Hide Code' : 'View Code'}</span>
					</Button>
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => copySnippet(SNIPPETS.motion, 'Motion Snippet')}
					>
						<Copy />
						<span>Copy</span>
					</Button>
				</div>
			</div>

			{#if showCode.motion}
				<div
					class="overflow-x-auto rounded-xl border border-slate-800 bg-[#0B1120] p-4 font-mono text-xs text-slate-300"
				>
					<pre>{SNIPPETS.motion}</pre>
				</div>
			{/if}

			<div class="grid grid-cols-1 gap-6 sm:grid-cols-2">
				<dl class="divide-y divide-slate-100 text-sm">
					<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
						<dt class="font-semibold text-slate-900">ชี้ที่ปุ่ม แล้วเปลี่ยนสี</dt>
						<dd class="text-slate-600 tabular-nums">150ms</dd>
					</div>
					<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
						<dt class="font-semibold text-slate-900">เปิดปิดสวิตช์</dt>
						<dd class="text-slate-600 tabular-nums">150ms</dd>
					</div>
					<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
						<dt class="font-semibold text-slate-900">หน้าต่างซ้อน ช่องเลือก ปฏิทิน</dt>
						<dd class="text-slate-600 tabular-nums">เปิดทันที ไม่มีเฟด</dd>
					</div>
					<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
						<dt class="font-semibold text-slate-900">แถบด้านข้าง</dt>
						<dd class="text-slate-600 tabular-nums">เปิด 500ms ปิด 300ms</dd>
					</div>
					<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
						<dt class="font-semibold text-slate-900">กดปุ่ม แล้วปุ่มขยับลง</dt>
						<dd class="text-slate-600 tabular-nums">1px</dd>
					</div>
					<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
						<dt class="font-semibold text-slate-900">จังหวะ เริ่มช้า เร็วตรงกลาง แล้วช้าลง</dt>
						<dd class="text-slate-600 tabular-nums">
							<code class="font-mono text-xs text-slate-500">cubic-bezier(0.4, 0, 0.2, 1)</code>
						</dd>
					</div>
				</dl>

				<div class="flex items-center justify-center">
					<Button class="h-11 {FOCUS_RING}">ลองกดดู</Button>
				</div>
			</div>
		</section>

		<!-- 📐 5. SPATIAL, RADIUS, SHADOW & DEPTH SYSTEM -->
		<section
			class="space-y-8 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs sm:p-10"
		>
			<div
				class="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center"
			>
				<div>
					<div class="flex items-center gap-2">
						<Ruler class="h-5 w-5 text-[#0A2647]" />
						<h2 class="text-xl font-bold text-slate-900">5. ระยะห่าง มุมโค้ง เงา และเส้นขอบ</h2>
					</div>
					<p class="mt-0.5 text-xs text-slate-500">
						ใช้ค่าเหล่านี้ทุกหน้า ค่าที่ขึ้นต้นด้วย sm: ใช้กับจอกว้างตั้งแต่ 640px
					</p>
				</div>
				<div class="flex items-center gap-2">
					<Button variant="outline" class="h-11 {FOCUS_RING}" onclick={() => toggleCode('spatial')}>
						<Code />
						<span>{showCode.spatial ? 'Hide Code' : 'View Code'}</span>
					</Button>
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => copySnippet(SNIPPETS.spatial, 'Spatial Spec')}
					>
						<Copy />
						<span>Copy</span>
					</Button>
				</div>
			</div>

			{#if showCode.spatial}
				<div
					class="overflow-x-auto rounded-xl border border-slate-800 bg-[#0B1120] p-4 font-mono text-xs text-slate-300"
				>
					<pre>{SNIPPETS.spatial}</pre>
				</div>
			{/if}

			<div class="grid grid-cols-1 gap-x-12 gap-y-6 lg:grid-cols-2">
				<div class="min-w-0 space-y-1">
					<h3 class="text-sm font-bold text-slate-900">ระยะห่าง</h3>
					<dl class="divide-y divide-slate-100 text-sm">
						<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
							<dt class="font-semibold text-slate-900">ระหว่างหัวข้อใหญ่</dt>
							<dd class="text-slate-600 tabular-nums">
								<code class="font-mono text-xs text-slate-500">space-y-12</code>
							</dd>
						</div>
						<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
							<dt class="font-semibold text-slate-900">ขอบในกล่องหัวข้อ</dt>
							<dd class="text-slate-600 tabular-nums">
								<code class="font-mono text-xs text-slate-500">p-6 sm:p-10</code>
							</dd>
						</div>
						<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
							<dt class="font-semibold text-slate-900">ขอบในการ์ด</dt>
							<dd class="text-slate-600 tabular-nums">
								<code class="font-mono text-xs text-slate-500">p-4 sm:p-5</code>
							</dd>
						</div>
						<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
							<dt class="font-semibold text-slate-900">ระหว่างการ์ด</dt>
							<dd class="text-slate-600 tabular-nums">
								<code class="font-mono text-xs text-slate-500">gap-4 sm:gap-6</code>
							</dd>
						</div>
						<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
							<dt class="font-semibold text-slate-900">ชื่อช่องกับช่องกรอก</dt>
							<dd class="text-slate-600 tabular-nums">
								<code class="font-mono text-xs text-slate-500">space-y-1.5</code>
							</dd>
						</div>
					</dl>
				</div>
				<div class="min-w-0 space-y-3">
					<div class="rounded-2xl border border-slate-200/80 bg-sky-100 p-6 sm:p-10">
						<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6">
							<Card.Root class="gap-0 rounded-xl bg-amber-100 p-4 shadow-2xs sm:p-5">
								<div class="space-y-1.5 bg-white">
									<Label for="sp-name" class="text-sm font-semibold text-slate-700">ชื่อศูนย์</Label
									>
									<Input id="sp-name" class="h-11 {FOCUS_RING}" placeholder="เช่น วัดกลาง" />
								</div>
							</Card.Root>
							<Card.Root class="gap-0 rounded-xl bg-amber-100 p-4 shadow-2xs sm:p-5">
								<div class="space-y-1.5 bg-white">
									<Label for="sp-cap" class="text-sm font-semibold text-slate-700"
										>รับได้ (คน)</Label
									>
									<Input id="sp-cap" class="h-11 {FOCUS_RING}" placeholder="เช่น 200" />
								</div>
							</Card.Root>
						</div>
					</div>
					<ul class="flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-600">
						<li class="flex items-center gap-2">
							<span class="size-4 rounded bg-sky-100 ring-1 ring-sky-300" aria-hidden="true"
							></span>ขอบในกล่องหัวข้อ และระหว่างการ์ด
						</li>
						<li class="flex items-center gap-2">
							<span class="size-4 rounded bg-amber-100 ring-1 ring-amber-300" aria-hidden="true"
							></span>ขอบในการ์ด
						</li>
					</ul>
				</div>
			</div>

			<div class="grid grid-cols-1 gap-x-12 gap-y-10 lg:grid-cols-2">
				<div class="min-w-0 space-y-1">
					<h3 class="text-sm font-bold text-slate-900">มุมโค้ง</h3>
					<ul class="divide-y divide-slate-100">
						<li class="flex items-center justify-between gap-4 py-3">
							<div class="min-w-0 space-y-0.5">
								<p class="text-sm font-semibold text-slate-900">กล่องหัวข้อ</p>
								<code class="font-mono text-xs text-slate-500">rounded-2xl</code>
							</div>
							<Card.Root class="w-36 shrink-0 gap-3 rounded-2xl p-3 shadow-2xs sm:w-60 sm:p-4">
								<p class="border-b border-slate-100 pb-2 text-sm font-bold text-slate-900">
									กล่องหัวข้อ
								</p>
								<div class="grid grid-cols-2 gap-2 sm:gap-3">
									<Card.Root
										class="h-14 items-center justify-center p-0 text-sm text-slate-600 shadow-2xs"
										>การ์ด</Card.Root
									>
									<Card.Root
										class="h-14 items-center justify-center p-0 text-sm text-slate-600 shadow-2xs"
										>การ์ด</Card.Root
									>
								</div>
							</Card.Root>
						</li>
						<li class="flex items-center justify-between gap-4 py-3">
							<div class="min-w-0 space-y-0.5">
								<p class="text-sm font-semibold text-slate-900">
									การ์ด หน้าต่างซ้อน ช่องเลือกที่กางออก
								</p>
								<code class="font-mono text-xs text-slate-500">rounded-xl</code>
							</div>
							<div class="flex w-36 shrink-0 justify-center">
								<Card.Root
									class="h-16 w-36 items-center justify-center rounded-xl p-0 text-sm text-slate-600 shadow-2xs"
									>การ์ด</Card.Root
								>
							</div>
						</li>
						<li class="flex items-center justify-between gap-4 py-3">
							<div class="min-w-0 space-y-0.5">
								<p class="text-sm font-semibold text-slate-900">ปุ่ม ปฏิทินที่เด้งขึ้น</p>
								<code class="font-mono text-xs text-slate-500">rounded-lg</code>
							</div>
							<div class="flex w-36 shrink-0 justify-center">
								<Button class="h-11 rounded-lg px-6 {FOCUS_RING}">บันทึก</Button>
							</div>
						</li>
						<li class="flex items-center justify-between gap-4 py-3">
							<div class="min-w-0 space-y-0.5">
								<p class="text-sm font-semibold text-slate-900">ช่องกรอก</p>
								<code class="font-mono text-xs text-slate-500">rounded-md</code>
							</div>
							<div class="flex w-36 shrink-0 justify-center">
								<Input
									class="h-11 {FOCUS_RING}"
									placeholder="ชื่อศูนย์"
									aria-label="ตัวอย่างมุมโค้งช่องกรอก"
								/>
							</div>
						</li>
						<li class="flex items-center justify-between gap-4 py-3">
							<div class="min-w-0 space-y-0.5">
								<p class="text-sm font-semibold text-slate-900">ป้ายเล็ก</p>
								<code class="font-mono text-xs text-slate-500">rounded-4xl</code>
							</div>
							<div class="flex w-36 shrink-0 justify-center">
								<Badge variant="secondary">SH001</Badge>
							</div>
						</li>
						<li class="flex items-center justify-between gap-4 py-3">
							<div class="min-w-0 space-y-0.5">
								<p class="text-sm font-semibold text-slate-900">ป้ายสถานะ</p>
								<code class="font-mono text-xs text-slate-500">rounded-full</code>
							</div>
							<div class="flex w-36 shrink-0 justify-center">
								<ReadinessStatusBadge verdict="ready" />
							</div>
						</li>
					</ul>
				</div>
				<div class="min-w-0 space-y-10">
					<div class="min-w-0 space-y-1">
						<h3 class="text-sm font-bold text-slate-900">เงา</h3>
						<ul class="divide-y divide-slate-100">
							<li class="flex items-center justify-between gap-4 py-3">
								<div class="min-w-0 space-y-0.5">
									<p class="text-sm font-semibold text-slate-900">พื้นหลังหน้า ไม่มีเงา</p>
									<code class="font-mono text-xs text-slate-500">shadow-none</code>
								</div>
								<div class="flex w-36 shrink-0 justify-center">
									<Card.Root
										class="h-16 w-36 items-center justify-center p-0 text-sm text-slate-600 shadow-none"
										>ไม่มีเงา</Card.Root
									>
								</div>
							</li>
							<li class="flex items-center justify-between gap-4 py-3">
								<div class="min-w-0 space-y-0.5">
									<p class="text-sm font-semibold text-slate-900">การ์ดทั่วไป</p>
									<code class="font-mono text-xs text-slate-500">shadow-2xs</code>
									<p class="text-xs text-slate-500">การ์ดกลางให้ shadow-sm มา ต้องใส่ค่านี้เอง</p>
								</div>
								<div class="flex w-36 shrink-0 justify-center">
									<Card.Root
										class="h-16 w-36 items-center justify-center p-0 text-sm text-slate-600 shadow-2xs"
										>การ์ด</Card.Root
									>
								</div>
							</li>
							<li class="flex items-center justify-between gap-4 py-3">
								<div class="min-w-0 space-y-0.5">
									<p class="text-sm font-semibold text-slate-900">ตอนชี้การ์ด</p>
									<code class="font-mono text-xs text-slate-500">shadow-xs</code>
								</div>
								<div class="flex w-36 shrink-0 justify-center">
									<Card.Root
										class="h-16 w-36 items-center justify-center p-0 text-sm text-slate-600 shadow-xs"
										>การ์ด</Card.Root
									>
								</div>
							</li>
							<li class="flex items-center justify-between gap-4 py-3">
								<div class="min-w-0 space-y-0.5">
									<p class="text-sm font-semibold text-slate-900">ปฏิทินที่เด้งขึ้น</p>
									<code class="font-mono text-xs text-slate-500">shadow-md</code>
								</div>
								<div class="flex w-36 shrink-0 justify-center">
									<Card.Root
										class="h-16 w-36 items-center justify-center p-0 text-sm text-slate-600 shadow-md"
										>ปฏิทิน</Card.Root
									>
								</div>
							</li>
							<li class="flex items-center justify-between gap-4 py-3">
								<div class="min-w-0 space-y-0.5">
									<p class="text-sm font-semibold text-slate-900">ช่องเลือกที่กางออก</p>
									<code class="font-mono text-xs text-slate-500">shadow-lg</code>
								</div>
								<div class="flex w-36 shrink-0 justify-center">
									<Card.Root
										class="h-16 w-36 items-center justify-center p-0 text-sm text-slate-600 shadow-lg"
										>ช่องเลือก</Card.Root
									>
								</div>
							</li>
							<li class="flex items-center justify-between gap-4 py-3">
								<div class="min-w-0 space-y-0.5">
									<p class="text-sm font-semibold text-slate-900">
										หน้าต่างซ้อน ไม่มีเงา มีแค่เส้นขอบบาง
									</p>
									<code class="font-mono text-xs text-slate-500">ring-1 ring-foreground/10</code>
								</div>
								<div class="flex w-36 shrink-0 justify-center">
									<Card.Root
										class="h-16 w-36 items-center justify-center border-0 p-0 text-sm text-slate-600 shadow-none ring-1 ring-foreground/10"
										>หน้าต่างซ้อน</Card.Root
									>
								</div>
							</li>
						</ul>
					</div>
					<div class="min-w-0 space-y-1">
						<h3 class="text-sm font-bold text-slate-900">เส้นขอบ</h3>
						<ul class="divide-y divide-slate-100">
							<li class="flex items-center justify-between gap-4 py-3">
								<div class="min-w-0 space-y-0.5">
									<p class="text-sm font-semibold text-slate-900">การ์ดและเส้นแบ่ง</p>
									<code class="font-mono text-xs text-slate-500">border-slate-200/80</code>
								</div>
								<div class="flex w-36 shrink-0 justify-center">
									<Card.Root
										class="h-16 w-36 items-center justify-center border border-slate-200/80 p-0 text-sm text-slate-600 shadow-2xs ring-0"
										>การ์ด</Card.Root
									>
								</div>
							</li>
							<li class="flex items-center justify-between gap-4 py-3">
								<div class="min-w-0 space-y-0.5">
									<p class="text-sm font-semibold text-slate-900">ช่องกรอก</p>
									<code class="font-mono text-xs text-slate-500">border-input</code>
								</div>
								<div class="flex w-36 shrink-0 justify-center">
									<Input
										class="h-11 {FOCUS_RING}"
										placeholder="ชื่อศูนย์"
										aria-label="ตัวอย่างเส้นขอบช่องกรอก"
									/>
								</div>
							</li>
							<li class="flex items-center justify-between gap-4 py-3">
								<div class="min-w-0 space-y-0.5">
									<p class="text-sm font-semibold text-slate-900">การ์ดมีสถานะ เช่น พร้อม</p>
									<code class="font-mono text-xs text-slate-500">border-emerald-200</code>
								</div>
								<div class="flex w-36 shrink-0 justify-center">
									<Card.Root
										class="h-16 w-36 items-center justify-center border border-emerald-200 p-0 text-sm text-slate-600 shadow-2xs ring-0"
										>พร้อม</Card.Root
									>
								</div>
							</li>
							<li class="flex items-center justify-between gap-4 py-3">
								<div class="min-w-0 space-y-0.5">
									<p class="text-sm font-semibold text-slate-900">
										กรอบตอนใช้คีย์บอร์ด (ต้องใส่เอง)
									</p>
									<code class="font-mono text-xs text-slate-500"
										>ring-2 ring-slate-900 ring-offset-2</code
									>
								</div>
								<div class="flex w-36 shrink-0 justify-center">
									<Button
										variant="outline"
										class="h-11 px-6 ring-2 ring-slate-900 ring-offset-2 {FOCUS_RING}">ค้นหา</Button
									>
								</div>
							</li>
						</ul>
					</div>
				</div>
			</div>
		</section>

		<!-- 6. สี -->
		<section
			class="space-y-8 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs sm:p-10"
		>
			<div
				class="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center"
			>
				<div>
					<div class="flex items-center gap-2">
						<Palette class="h-5 w-5 text-[#0A2647]" />
						<h2 class="text-xl font-bold text-slate-900">6. สี</h2>
					</div>
					<p class="mt-0.5 text-xs text-slate-500">สีที่ใช้ทั้งเว็บ และสีประจำแต่ละฝ่าย</p>
				</div>
				<div class="flex items-center gap-2">
					<Button variant="outline" class="h-11 {FOCUS_RING}" onclick={() => toggleCode('colors')}>
						<Code />
						<span>{showCode.colors ? 'Hide Code' : 'View Code'}</span>
					</Button>
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => copySnippet(SNIPPETS.colors, 'Unified Color Snippet')}
					>
						<Copy />
						<span>Copy</span>
					</Button>
				</div>
			</div>

			{#if showCode.colors}
				<div
					class="overflow-x-auto rounded-xl border border-slate-800 bg-[#0B1120] p-4 font-mono text-xs text-slate-300"
				>
					<pre>{SNIPPETS.colors}</pre>
				</div>
			{/if}

			<div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
				{#each mainColors as c (c.name)}
					<div class="space-y-2">
						<div class="h-14 rounded-lg border border-slate-200/80 {c.bg}"></div>
						<div>
							<div class="text-sm font-semibold text-slate-900">{c.name}</div>
							<div class="text-xs text-slate-500">{c.use}</div>
							<code class="font-mono text-xs text-slate-500">{c.code}</code>
						</div>
					</div>
				{/each}
			</div>

			<div class="space-y-3">
				<h3 class="text-sm font-bold text-slate-900">สีประจำฝ่าย</h3>
				<p class="text-sm text-slate-600">
					แต่ละฝ่ายใช้สีเดียวกันทุกหน้า บอกว่าเป็นงานของฝ่ายไหนเท่านั้น ไม่ใช้บอกสถานะ
				</p>
				<ul class="grid grid-cols-1 gap-3 sm:grid-cols-2">
					{#each DOMAIN_IDS as id (id)}
						<li class="flex items-center gap-3 text-sm">
							<span class="size-8 shrink-0 rounded-lg" style:background-color="var(--domain-{id})"
							></span>
							<span class="font-semibold text-slate-900">{colors.domain[id].name}</span>
							<code class="font-mono text-xs text-slate-500">domain-{id}</code>
						</li>
					{/each}
				</ul>
			</div>
		</section>

		<!-- 7. ตัวอักษร -->
		<section
			class="space-y-6 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs sm:p-10"
		>
			<div
				class="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center"
			>
				<div>
					<div class="flex items-center gap-2">
						<Type class="h-5 w-5 text-[#0A2647]" />
						<h2 class="text-xl font-bold text-slate-900">7. ตัวอักษร</h2>
					</div>
					<p class="mt-0.5 text-xs text-slate-500">ใช้ขนาดตามหน้าที่ของข้อความ</p>
				</div>
				<div class="flex items-center gap-2">
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => toggleCode('typography')}
					>
						<Code />
						<span>{showCode.typography ? 'Hide Code' : 'View Code'}</span>
					</Button>
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => copySnippet(SNIPPETS.typography, 'Typography Snippet')}
					>
						<Copy />
						<span>Copy</span>
					</Button>
				</div>
			</div>

			{#if showCode.typography}
				<div
					class="overflow-x-auto rounded-xl border border-slate-800 bg-[#0B1120] p-4 font-mono text-xs text-slate-300"
				>
					<pre>{SNIPPETS.typography}</pre>
				</div>
			{/if}

			<ul class="divide-y divide-slate-100">
				{#each textStyles as t (t.name)}
					<li
						class="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
					>
						<span class="shrink-0 {t.classes}">{t.name}</span>
						<code class="font-mono text-xs text-slate-500">{t.classes}</code>
					</li>
				{/each}
			</ul>
		</section>

		<!-- 8. ฟอร์ม -->
		<section
			class="space-y-6 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs sm:p-10"
		>
			<div
				class="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center"
			>
				<div>
					<div class="flex items-center gap-2">
						<Layers class="h-5 w-5 text-[#0A2647]" />
						<h2 class="text-xl font-bold text-slate-900">8. ฟอร์ม</h2>
					</div>
					<p class="mt-0.5 text-xs text-slate-500">
						ชื่อช่องเป็นตัวหนา อยู่เหนือช่องกรอก และช่องสูง h-11
					</p>
				</div>
				<div class="flex items-center gap-2">
					<Button variant="outline" class="h-11 {FOCUS_RING}" onclick={() => toggleCode('forms')}>
						<Code />
						<span>{showCode.forms ? 'Hide Code' : 'View Code'}</span>
					</Button>
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => copySnippet(SNIPPETS.forms, 'Forms Snippet')}
					>
						<Copy />
						<span>Copy</span>
					</Button>
				</div>
			</div>

			{#if showCode.forms}
				<div
					class="overflow-x-auto rounded-xl border border-slate-800 bg-[#0B1120] p-4 font-mono text-xs text-slate-300"
				>
					<pre>{SNIPPETS.forms}</pre>
				</div>
			{/if}

			<div class="space-y-8">
				<div class="space-y-4">
					<h3 class="text-sm font-bold text-slate-900">พิมพ์</h3>
					<div class="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
						<div class="min-w-0 space-y-1.5">
							<div class="flex items-baseline justify-between gap-2">
								<Label for="f-name" class="text-sm font-semibold text-slate-700"
									>ข้อความ <span class="text-red-500">*</span></Label
								><code class="font-mono text-xs text-slate-500">Input</code>
							</div>
							<Input id="f-name" bind:value={sampleName} class="h-11 text-sm {FOCUS_RING}" />
						</div>
						<div class="min-w-0 space-y-1.5">
							<div class="flex items-baseline justify-between gap-2">
								<Label for="f-num" class="text-sm font-semibold text-slate-700">ตัวเลข</Label><code
									class="font-mono text-xs text-slate-500">Input type="number"</code
								>
							</div>
							<Input id="f-num" type="number" min="0" value="4" class="h-11 text-sm {FOCUS_RING}" />
						</div>
						<div class="min-w-0 space-y-1.5">
							<div class="flex items-baseline justify-between gap-2">
								<Label for="f-pass" class="text-sm font-semibold text-slate-700">รหัสผ่าน</Label
								><code class="font-mono text-xs text-slate-500">Input + ปุ่มตา</code>
							</div>
							<div class="relative">
								<Input
									id="f-pass"
									type={showPassword ? 'text' : 'password'}
									bind:value={samplePassword}
									autocomplete="off"
									class="h-11 pr-12 text-sm {FOCUS_RING}"
								/>
								<Button
									variant="ghost"
									size="icon"
									class="absolute top-0 right-0 h-full min-w-11 hover:bg-transparent {FOCUS_RING}"
									aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
									onclick={() => (showPassword = !showPassword)}
								>
									{#if showPassword}<EyeOff class="size-4 text-slate-500" />{:else}<Eye
											class="size-4 text-slate-500"
										/>{/if}
								</Button>
							</div>
						</div>
						<div class="min-w-0 space-y-1.5">
							<div class="flex items-baseline justify-between gap-2">
								<Label for="f-find" class="text-sm font-semibold text-slate-700">ค้นหา</Label><code
									class="font-mono text-xs text-slate-500">Input type="search"</code
								>
							</div>
							<div class="relative">
								<Search
									class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-500"
									aria-hidden="true"
								/>
								<Input
									id="f-find"
									type="search"
									bind:value={sampleFind}
									placeholder="พิมพ์ชื่อหรือเบอร์โทร"
									autocomplete="off"
									class="h-11 pl-9 text-sm {FOCUS_RING}"
								/>
							</div>
						</div>
						<div class="relative min-w-0">
							<code class="absolute top-0 right-0 font-mono text-xs text-slate-500">QtyStepper</code
							>
							<QtyStepper
								id="f-qty"
								label="เพิ่มลดจำนวน"
								bind:value={sampleQty}
								max="40"
								unit="ชุด"
							/>
						</div>
						<div class="min-w-0 space-y-1.5">
							<div class="flex items-baseline justify-between gap-2">
								<Label for="f-err" class="text-sm font-semibold text-slate-700">กรอกผิด</Label><code
									class="font-mono text-xs text-slate-500">Input aria-invalid</code
								>
							</div>
							<Input
								id="f-err"
								bind:value={sampleErrorInput}
								aria-invalid={true}
								aria-describedby="f-err-msg"
								class="h-11 text-sm {FOCUS_RING} aria-invalid:focus-visible:ring-slate-900"
							/>
							<p id="f-err-msg" class="text-xs text-red-600">ไม่พบรหัสนี้ ตรวจสอบแล้วกรอกใหม่</p>
						</div>
						<div class="min-w-0 space-y-1.5">
							<div class="flex items-baseline justify-between gap-2">
								<Label for="f-dis" class="text-sm font-semibold text-slate-700">แก้ไม่ได้</Label
								><code class="font-mono text-xs text-slate-500">Input disabled</code>
							</div>
							<Input id="f-dis" value="HH-0001" disabled class="h-11 text-sm {FOCUS_RING}" />
						</div>
						<div class="min-w-0 space-y-1.5 sm:col-span-2 lg:col-span-3">
							<div class="flex items-baseline justify-between gap-2">
								<Label for="f-note" class="text-sm font-semibold text-slate-700"
									>ข้อความยาว มีตัวนับ</Label
								><code class="font-mono text-xs text-slate-500">Textarea</code>
							</div>
							<Textarea
								id="f-note"
								rows={3}
								maxlength={NOTE_MAX}
								bind:value={sampleNote}
								aria-describedby="f-note-count"
								class="w-full text-sm {FOCUS_RING}"
							/>
							<p id="f-note-count" class="text-right text-xs text-slate-600 tabular-nums">
								{sampleNote.length}/{NOTE_MAX}
							</p>
						</div>
					</div>
				</div>
				<div class="space-y-4">
					<h3 class="text-sm font-bold text-slate-900">แนบไฟล์</h3>
					<div class="grid grid-cols-1 gap-5 md:grid-cols-2">
						<div class="min-w-0 space-y-1.5">
							<span class="text-sm font-semibold text-slate-700">ไฟล์และรูปขนาดใหญ่</span>
							<label
								for="f-upload"
								ondragover={(e) => {
									e.preventDefault();
									uploadDrag = true;
								}}
								ondragleave={() => (uploadDrag = false)}
								ondrop={(e) => {
									e.preventDefault();
									uploadDrag = false;
									pickUpload(e.dataTransfer?.files[0]);
								}}
								class={[
									'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors focus-within:ring-2 focus-within:ring-slate-900 focus-within:ring-offset-2 hover:bg-muted/40',
									uploadDrag
										? 'border-primary bg-primary/5'
										: uploadError
											? 'border-destructive'
											: 'border-slate-400 hover:border-slate-500'
								]}
							>
								<Upload class="size-8 text-slate-500" aria-hidden="true" />
								<span class="max-w-full text-sm font-medium break-words"
									>{uploadName || 'ลากไฟล์มาวางที่นี่ หรือคลิกเพื่อเลือกไฟล์'}</span
								>
								<span id="f-upload-help" class="text-xs text-slate-500">png / jpeg / webp</span>
								<input
									id="f-upload"
									type="file"
									accept="image/png,image/jpeg,image/webp"
									class="sr-only"
									aria-invalid={uploadError ? true : undefined}
									aria-describedby={uploadError ? 'f-upload-help f-upload-error' : 'f-upload-help'}
									onchange={(e) => pickUpload(e.currentTarget.files?.[0])}
								/>
							</label>
							{#if uploadError}<p id="f-upload-error" class="text-xs text-red-600">
									{uploadError}
								</p>{/if}
						</div>
						<div class="min-w-0 space-y-1.5">
							<span class="text-sm font-semibold text-slate-700">รูปคนหรือสัตว์เลี้ยง</span>
							<div class="flex items-center gap-4">
								<div
									class="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-border bg-muted/30"
								>
									{#if photoUrl}
										<img src={photoUrl} alt="รูปที่เลือก" class="size-full object-cover" />
									{:else}
										<Camera class="size-6 text-slate-400" aria-hidden="true" />
									{/if}
								</div>
								<div class="flex flex-wrap items-center gap-2">
									<div>
										<input
											id="f-photo"
											type="file"
											accept="image/*"
											class="peer sr-only"
											onchange={(e) => {
												pickPhoto(e.currentTarget.files?.[0]);
												e.currentTarget.value = '';
											}}
										/>
										<label
											for="f-photo"
											class="{buttonVariants({
												variant: 'outline'
											})} h-11 cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-slate-900 peer-focus-visible:ring-offset-2"
										>
											<Camera aria-hidden="true" />
											{photoUrl ? 'เปลี่ยนรูป' : 'เลือกรูป'}
										</label>
									</div>
									{#if photoUrl}<Button
											variant="ghost"
											class="h-11 text-destructive hover:bg-destructive/10 hover:text-destructive {FOCUS_RING}"
											onclick={clearPhoto}>ลบรูป</Button
										>{/if}
								</div>
							</div>
						</div>
					</div>
				</div>
				<div class="space-y-4">
					<h3 class="text-sm font-bold text-slate-900">เลือกจากรายการ</h3>
					<div class="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
						<div class="min-w-0 space-y-1.5">
							<div class="flex items-baseline justify-between gap-2">
								<Label for="f-zone" class="text-sm font-semibold text-slate-700">รายการสั้น</Label
								><code class="font-mono text-xs text-slate-500">Select</code>
							</div>
							<Select.Root type="single" bind:value={sampleZone}>
								<Select.Trigger
									id="f-zone"
									class="w-full text-sm data-[size=default]:h-11 {FOCUS_RING}"
								>
									<span class="truncate"
										>{zoneOptions.find((o) => o.value === sampleZone)?.label ?? 'เลือกโซน'}</span
									>
								</Select.Trigger>
								<Select.Content>
									{#each zoneOptions as opt (opt.value)}
										<Select.Item value={opt.value} label={opt.label}>{opt.label}</Select.Item>
									{/each}
								</Select.Content>
							</Select.Root>
						</div>
						<div class="min-w-0 space-y-1.5">
							<div class="flex items-baseline justify-between gap-2">
								<Label for="f-search" class="text-sm font-semibold text-slate-700"
									>เลือกแบบค้นหา</Label
								><code class="font-mono text-xs text-slate-500">ui/search-select</code>
							</div>
							<SearchSelect
								items={zoneOptions}
								bind:value={sampleSearch}
								placeholder="พิมพ์ชื่อโซน"
								emptyText="ไม่พบโซน"
								class="h-11 w-full text-sm {FOCUS_RING}"
								controlProps={{ id: 'f-search' }}
							/>
						</div>
						<div class="min-w-0 space-y-1.5 sm:col-span-2 lg:col-span-3">
							<div class="flex items-baseline justify-between gap-2">
								<Label for="f-tags" class="text-sm font-semibold text-slate-700"
									>เลือกเป็นแท็ก</Label
								><code class="font-mono text-xs text-slate-500">MasterTagInput</code>
							</div>
							<div
								class="[&_li]:rounded-lg [&_li]:border-primary [&_li]:bg-primary/10 [&_li]:font-bold [&_li]:text-primary [&_li_button]:rounded-lg [&_li_button]:text-primary [&_li_button:hover]:bg-primary/10 [&_li_button:hover]:text-primary"
							>
								<MasterTagInput
									id="f-tags"
									items={tagOptions}
									bind:value={sampleTags}
									placeholder="เลือกหรือพิมพ์เพิ่ม"
									searchPlaceholder="ค้นหาโรคประจำตัว"
									listLabel="โรคประจำตัวที่เลือก"
								/>
							</div>
						</div>
					</div>
				</div>
				<div class="space-y-4">
					<h3 class="text-sm font-bold text-slate-900">วันที่และเวลา</h3>
					<div class="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
						<div class="min-w-0 space-y-1.5">
							<div class="flex items-baseline justify-between gap-2">
								<Label for="f-date" class="text-sm font-semibold text-slate-700">วันที่</Label><code
									class="font-mono text-xs text-slate-500">DatePicker</code
								>
							</div>
							<DatePicker
								id="f-date"
								bind:value={sampleDate}
								format={formatThaiShortDate}
								class="h-11 w-full text-sm {FOCUS_RING}"
							/>
						</div>
						<div class="min-w-0 space-y-1.5">
							<div class="flex items-baseline justify-between gap-2">
								<Label for="f-time" class="text-sm font-semibold text-slate-700">เวลา</Label><code
									class="font-mono text-xs text-slate-500">TimePicker</code
								>
							</div>
							<TimePicker
								id="f-time"
								bind:value={sampleTime}
								class="h-11 w-full text-sm {FOCUS_RING}"
							/>
						</div>
						<div class="min-w-0 space-y-1.5">
							<div class="flex items-baseline justify-between gap-2">
								<span class="text-sm font-semibold text-slate-700">ช่วงวันที่</span><code
									class="font-mono text-xs text-slate-500">DateRangePicker</code
								>
							</div>
							<DateRangePicker
								from={sampleRange.from}
								to={sampleRange.to}
								onRangeChange={(next) => (sampleRange = next)}
								ariaLabel="ช่วงวันที่"
								class="h-11 min-w-0 text-sm [&_svg]:mr-1.5 {FOCUS_RING}"
							/>
						</div>
					</div>
				</div>
				<div class="space-y-4">
					<h3 class="text-sm font-bold text-slate-900">ติ๊กและเปิดปิด</h3>
					<div class="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
						<div class="min-w-0 space-y-1.5">
							<div class="flex items-baseline justify-between gap-2">
								<span class="text-sm font-semibold text-slate-700">เลือกได้หลายข้อ</span><code
									class="font-mono text-xs text-slate-500">Checkbox</code
								>
							</div>
							<div class="flex min-h-11 items-center gap-3">
								<Checkbox
									id="chk-special"
									bind:checked={needSpecialCare}
									class={FOCUS_RING}
								/><Label for="chk-special" class="text-sm">ขอเตียงพยาบาล</Label>
							</div>
						</div>
						<div class="min-w-0 space-y-1.5">
							<div class="flex items-baseline justify-between gap-2">
								<span class="text-sm font-semibold text-slate-700">เลือกได้ข้อเดียว</span><code
									class="font-mono text-xs text-slate-500">RadioGroup</code
								>
							</div>
							<RadioGroup.Root
								bind:value={sampleMeal}
								aria-label="ประเภทอาหาร"
								class="flex min-h-11 flex-wrap items-center gap-5"
							>
								<div class="flex items-center gap-2">
									<RadioGroup.Item value="normal" id="r-normal" class={FOCUS_RING} /><Label
										for="r-normal"
										class="text-sm">ทั่วไป</Label
									>
								</div>
								<div class="flex items-center gap-2">
									<RadioGroup.Item value="halal" id="r-halal" class={FOCUS_RING} /><Label
										for="r-halal"
										class="text-sm">ฮาลาล</Label
									>
								</div>
							</RadioGroup.Root>
						</div>
						<div class="min-w-0 space-y-1.5">
							<div class="flex items-baseline justify-between gap-2">
								<span class="text-sm font-semibold text-slate-700">เปิดหรือปิด</span><code
									class="font-mono text-xs text-slate-500">Switch</code
								>
							</div>
							<div class="flex min-h-11 items-center gap-3">
								<Switch id="sw-notify" bind:checked={isNotifyOn} class={FOCUS_RING} /><Label
									for="sw-notify"
									class="text-sm">รับการแจ้งเตือน</Label
								>
							</div>
						</div>
						<div class="min-w-0 space-y-1.5 sm:col-span-2 lg:col-span-3">
							<div class="flex items-baseline justify-between gap-2">
								<span class="text-sm font-semibold text-slate-700">เลือกสถานะ ได้ข้อเดียว</span
								><code class="font-mono text-xs text-slate-500">ToggleGroup</code>
							</div>
							<ToggleGroup.Root
								type="single"
								variant="outline"
								size="sm"
								spacing={1}
								class="flex-wrap"
								aria-label="สถานะ"
								bind:value={() => sampleStatus, (v) => v && (sampleStatus = v)}
							>
								{#each statusChoices as opt (opt.value)}
									<ToggleGroup.Item
										value={opt.value}
										class="h-auto min-h-11 rounded-lg border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold {opt.activeClass} {FOCUS_RING}"
									>
										<opt.icon class="size-3.5" aria-hidden="true" />
										{opt.label}
									</ToggleGroup.Item>
								{/each}
							</ToggleGroup.Root>
							<p class="text-xs text-slate-500">ใช้ในหน้าประเมินความพร้อมศูนย์</p>
						</div>
						<div class="min-w-0 space-y-1.5 sm:col-span-2 lg:col-span-3">
							<div class="flex items-baseline justify-between gap-2">
								<span class="text-sm font-semibold text-slate-700">เลือกประเภท ได้หลายข้อ</span
								><code class="font-mono text-xs text-slate-500">ToggleGroup</code>
							</div>
							<ToggleGroup.Root
								type="multiple"
								variant="outline"
								size="sm"
								spacing={1}
								class="flex-wrap"
								aria-label="ประเภทของที่เก็บได้"
								bind:value={sampleTypes}
							>
								{#each typeChoices as label (label)}
									<ToggleGroup.Item
										value={label}
										class="h-auto min-h-11 rounded-lg border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-primary/5 hover:text-primary data-[state=on]:border-primary data-[state=on]:bg-primary/10 data-[state=on]:font-bold data-[state=on]:text-primary {FOCUS_RING}"
									>
										{#if sampleTypes.includes(label)}<Check
												class="size-3.5"
												aria-hidden="true"
											/>{/if}
										{label}
									</ToggleGroup.Item>
								{/each}
							</ToggleGroup.Root>
							<p class="text-xs text-slate-500">
								ปุ่มแบบเดียวกับข้างบน ตัวที่เลือกมีเครื่องหมายถูก
							</p>
						</div>
					</div>
				</div>
			</div>
		</section>

		<!-- 9. ป้ายสถานะ -->
		<section
			class="space-y-6 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs sm:p-10"
		>
			<div
				class="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center"
			>
				<div>
					<div class="flex items-center gap-2">
						<HeartPulse class="h-5 w-5 text-[#0A2647]" />
						<h2 class="text-xl font-bold text-slate-900">9. ป้ายสถานะ</h2>
					</div>
					<p class="mt-0.5 text-xs text-slate-500">ทุกป้ายมีขอบ ไอคอน และคำบอกสถานะ</p>
				</div>
				<div class="flex items-center gap-2">
					<Button variant="outline" class="h-11 {FOCUS_RING}" onclick={() => toggleCode('badges')}>
						<Code />
						<span>{showCode.badges ? 'Hide Code' : 'View Code'}</span>
					</Button>
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => copySnippet(SNIPPETS.badges, 'Badges Snippet')}
					>
						<Copy />
						<span>Copy</span>
					</Button>
				</div>
			</div>

			{#if showCode.badges}
				<div
					class="overflow-x-auto rounded-xl border border-slate-800 bg-[#0B1120] p-4 font-mono text-xs text-slate-300"
				>
					<pre>{SNIPPETS.badges}</pre>
				</div>
			{/if}

			<div class="flex flex-wrap items-center gap-2.5">
				<ReadinessStatusBadge verdict="ready" />
				<ReadinessStatusBadge verdict="conditional_pass" />
				<ReadinessStatusBadge verdict="not_ready" />
				<ReadinessStatusBadge verdict="pending_improvement" />
				<ReadinessStatusBadge />
			</div>
		</section>

		<!-- 10. กล่องแจ้งเตือน -->
		<section
			class="space-y-6 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs sm:p-10"
		>
			<div
				class="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center"
			>
				<div>
					<div class="flex items-center gap-2">
						<AlertTriangle class="h-5 w-5 text-[#0A2647]" />
						<h2 class="text-xl font-bold text-slate-900">10. กล่องแจ้งเตือน</h2>
					</div>
					<p class="mt-0.5 text-xs text-slate-500">
						ใช้ไอคอนคู่กับข้อความ บอกว่าเกิดอะไรขึ้นและต้องทำอะไรต่อ
					</p>
				</div>
				<div class="flex items-center gap-2">
					<Button variant="outline" class="h-11 {FOCUS_RING}" onclick={() => toggleCode('alerts')}>
						<Code />
						<span>{showCode.alerts ? 'Hide Code' : 'View Code'}</span>
					</Button>
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => copySnippet(SNIPPETS.alerts, 'Alerts Snippet')}
					>
						<Copy />
						<span>Copy</span>
					</Button>
				</div>
			</div>

			{#if showCode.alerts}
				<div
					class="overflow-x-auto rounded-xl border border-slate-800 bg-[#0B1120] p-4 font-mono text-xs text-slate-300"
				>
					<pre>{SNIPPETS.alerts}</pre>
				</div>
			{/if}

			<div class="space-y-3">
				<Alert.Root variant="destructive" class="border-destructive/40 bg-destructive/5">
					<AlertCircle />
					<Alert.Title>บันทึกข้อมูลไม่สำเร็จ</Alert.Title>
					<Alert.Description>ตรวจสอบเน็ตแล้วลองใหม่</Alert.Description>
				</Alert.Root>
				<SystemBanner variant="warning" message="เชื่อมต่อฐานข้อมูลไม่ได้" fixed={false} />
			</div>
		</section>

		<!-- 11. การ์ด -->
		<section
			class="space-y-6 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs sm:p-10"
		>
			<div
				class="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center"
			>
				<div>
					<div class="flex items-center gap-2">
						<LayoutGrid class="h-5 w-5 text-[#0A2647]" />
						<h2 class="text-xl font-bold text-slate-900">11. การ์ด</h2>
					</div>
					<p class="mt-0.5 text-xs text-slate-500">ใช้แสดงตัวเลขสรุป กดเลือกเพื่อกรองรายการได้</p>
				</div>
				<div class="flex items-center gap-2">
					<Button variant="outline" class="h-11 {FOCUS_RING}" onclick={() => toggleCode('cards')}>
						<Code />
						<span>{showCode.cards ? 'Hide Code' : 'View Code'}</span>
					</Button>
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => copySnippet(SNIPPETS.cards, 'Card Snippet')}
					>
						<Copy />
						<span>Copy</span>
					</Button>
				</div>
			</div>

			{#if showCode.cards}
				<div
					class="overflow-x-auto rounded-xl border border-slate-800 bg-[#0B1120] p-4 font-mono text-xs text-slate-300"
				>
					<pre>{SNIPPETS.cards}</pre>
				</div>
			{/if}

			<div class="grid grid-cols-1 gap-6 sm:grid-cols-2 sm:gap-10">
				<ul class="list-disc space-y-4 pl-5 text-sm text-slate-600 marker:text-slate-400">
					<li>
						<strong class="text-slate-900">การ์ดขาวบนพื้นสีอ่อน</strong> — หน้างานใช้พื้นสีอ่อนของฝ่าย
						เช่น ฟ้าอ่อน (#E4F0FF) หน้าอื่นใช้เทาอ่อน (#F8FAFC)
					</li>
					<li>
						<strong class="text-slate-900">ชื่อซ้าย ไอคอนขวา</strong> — ชื่อการ์ดและไอคอนใช้สีเดียวกัน
						ไอคอนอยู่ในกล่องสีอ่อน
					</li>
					<li>
						<strong class="text-slate-900">ตัวเลขเด่นที่สุด</strong> — ตัวเลขใหญ่และหนา หน่วยตัวเล็กอยู่ข้าง
						ๆ คำอธิบายสั้น ๆ อยู่บรรทัดล่าง
					</li>
					<li>
						<strong class="text-slate-900">ใบที่เลือกมีขอบสีรอบใบ</strong> — พื้นเป็นสีอ่อนด้วย ใบที่ไม่ได้เลือกใช้ขอบเทาบาง
						ไม่ใช้แถบสีด้านเดียว
					</li>
				</ul>

				<div class="grid content-center gap-4 rounded-xl bg-domain-registration-subtle p-6">
					{#each specCards as c (c.title)}
						<Card.Root class="gap-2 p-4 shadow-2xs {c.card}">
							<div class="flex items-center justify-between gap-2">
								<h3 class="text-sm font-semibold {c.titleColor}">{c.title}</h3>
								<span class="flex size-7 items-center justify-center rounded-lg {c.iconBox}">
									<c.icon class="size-4" aria-hidden="true" />
								</span>
							</div>
							<div>
								<p class="text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
									{c.value} <span class="text-xs font-normal text-slate-500">คน</span>
								</p>
								<p class="text-xs text-slate-500">{c.note}</p>
							</div>
						</Card.Root>
					{/each}
				</div>
			</div>
		</section>

		<!-- 12. ค้นหา ตัวกรอง และตาราง -->
		<section
			class="space-y-6 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs sm:p-10"
		>
			<div
				class="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center"
			>
				<div>
					<div class="flex items-center gap-2">
						<Search class="h-5 w-5 text-[#0A2647]" />
						<h2 class="text-xl font-bold text-slate-900">12. ค้นหา ตัวกรอง และตาราง</h2>
					</div>
					<p class="mt-0.5 text-xs text-slate-500">
						ค้นหาและตัวกรองอยู่กล่องบน ตารางอยู่กล่องล่าง ทุกคอลัมน์ชิดซ้าย
						ปุ่มสลับมุมมองอยู่มุมขวาบน แถวเดียวกับชื่อรายการ ใช้จัดกลุ่มรายการชุดเดิมใหม่
						กดแล้วเปลี่ยนทันที รายการที่แบ่งหน้าแสดงหน้าละ 10 รายการ
					</p>
				</div>
				<div class="flex items-center gap-2">
					<Button variant="outline" class="h-11 {FOCUS_RING}" onclick={() => toggleCode('tables')}>
						<Code />
						<span>{showCode.tables ? 'Hide Code' : 'View Code'}</span>
					</Button>
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => copySnippet(SNIPPETS.tables, 'Table Snippet')}
					>
						<Copy />
						<span>Copy</span>
					</Button>
				</div>
			</div>

			{#if showCode.tables}
				<div
					class="overflow-x-auto rounded-xl border border-slate-800 bg-[#0B1120] p-4 font-mono text-xs text-slate-300"
				>
					<pre>{SNIPPETS.tables}</pre>
				</div>
			{/if}

			{#snippet filterExample(code: string)}
				{#if code === 'Input type="search"'}
					<div class="relative">
						<Search
							class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-500"
							aria-hidden="true"
						/>
						<Input
							type="search"
							aria-label="ค้นหาเลขที่ตั๋วหรือผู้ร้องขอ"
							bind:value={fieldDemo.text}
							placeholder="ค้นหาเลขที่ตั๋วหรือผู้ร้องขอ"
							autocomplete="off"
							class="h-11 pl-9 text-sm {FOCUS_RING}"
						/>
					</div>
				{:else if code === 'Select'}
					<div class="grid gap-4 sm:grid-cols-2">
						<div class="min-w-0 space-y-1.5">
							<Label for="ff-status" class="text-sm font-semibold text-slate-700">สถานะ</Label>
							<Select.Root type="single" bind:value={fieldDemo.status}>
								<Select.Trigger id="ff-status" class="w-full data-[size=default]:h-11 {FOCUS_RING}">
									{ticketStatuses.find((o) => o.value === fieldDemo.status)?.label ?? 'ทุกสถานะ'}
								</Select.Trigger>
								<Select.Content>
									<Select.Item value="" label="ทุกสถานะ" />
									{#each ticketStatuses as option (option.value)}
										<Select.Item value={option.value} label={option.label} />
									{/each}
								</Select.Content>
							</Select.Root>
						</div>
						<div class="min-w-0 space-y-1.5">
							<Label for="ff-type" class="text-sm font-semibold text-slate-700">ประเภท</Label>
							<Select.Root type="single" bind:value={fieldDemo.type}>
								<Select.Trigger id="ff-type" class="w-full data-[size=default]:h-11 {FOCUS_RING}">
									{ticketTypes.find((o) => o.value === fieldDemo.type)?.label ?? 'ทุกประเภท'}
								</Select.Trigger>
								<Select.Content>
									<Select.Item value="" label="ทุกประเภท" />
									{#each ticketTypes as option (option.value)}
										<Select.Item value={option.value} label={option.label} />
									{/each}
								</Select.Content>
							</Select.Root>
						</div>
					</div>
				{:else if code === 'SearchSelect'}
					<div class="min-w-0 space-y-1.5">
						<Label for="ff-place" class="text-sm font-semibold text-slate-700">จุดหมาย</Label>
						<SearchSelect
							items={ticketPlaces}
							bind:value={fieldDemo.place}
							placeholder="ทุกจุดหมาย"
							emptyText="ไม่พบจุดหมาย"
							class="h-11 w-full text-sm {FOCUS_RING}"
							controlProps={{ id: 'ff-place' }}
						/>
					</div>
				{:else if code === 'DateRangePicker'}
					<div class="min-w-0 space-y-1.5">
						<Label for="ff-range" class="text-sm font-semibold text-slate-700">วันที่สร้าง</Label>
						<DateRangePicker
							id="ff-range"
							ariaLabel="วันที่สร้าง"
							from={fieldDemo.from}
							to={fieldDemo.to}
							onRangeChange={(next) => (fieldDemo = { ...fieldDemo, ...next })}
							class="h-11 min-w-0 bg-white text-sm [&_svg]:mr-1.5 {FOCUS_RING}"
						/>
					</div>
				{:else if code === 'Switch'}
					<div class="flex min-h-11 items-center gap-2.5">
						<Switch id="ff-open" bind:checked={fieldDemo.openOnly} class={FOCUS_RING} />
						<Label for="ff-open" class="cursor-pointer text-sm text-slate-700"
							>เฉพาะตั๋วที่ยังไม่เสร็จ</Label
						>
					</div>
				{:else if code === 'Tabs'}
					<Tabs.Root value="ticket">
						<Tabs.List
							class="h-11 w-full gap-1 border border-slate-200 bg-white p-1 shadow-2xs sm:w-auto sm:self-start"
							aria-label="ตัวอย่างปุ่มสลับมุมมอง"
						>
							<Tabs.Trigger value="ticket" class={VIEW_TAB}>ตามตั๋ว</Tabs.Trigger>
							<Tabs.Trigger value="place" class={VIEW_TAB}>แยกตามจุดหมาย</Tabs.Trigger>
						</Tabs.List>
					</Tabs.Root>
				{/if}
			{/snippet}

			<div class="space-y-3">
				<div>
					<h3 class="text-sm font-bold text-slate-900">ใช้ช่องไหนกับข้อมูลอะไร</h3>
					<p class="text-sm text-slate-600">หน้าตาของแต่ละช่อง ลองกดเล่นได้</p>
				</div>
				<Table.Root containerClass="rounded-xl border border-slate-200/80 bg-white shadow-2xs">
					<Table.Header class="bg-slate-50">
						<Table.Row>
							<Table.Head class="px-4 text-xs font-semibold text-slate-600"
								>ข้อมูลที่กรอง</Table.Head
							>
							<Table.Head class="px-4 text-xs font-semibold text-slate-600">ใช้ช่อง</Table.Head>
							<Table.Head class="w-1/2 min-w-60 px-4 text-xs font-semibold text-slate-600"
								>ตัวอย่าง</Table.Head
							>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each filterRules as rule (rule.code)}
							<Table.Row>
								<Table.Cell class="px-4 py-3">{rule.data}</Table.Cell>
								<Table.Cell class="px-4 py-3">
									<span class="font-semibold text-slate-900">{rule.field}</span>
									<code class="ml-1 font-mono text-xs text-slate-500">{rule.code}</code>
								</Table.Cell>
								<Table.Cell class="min-w-60 px-4 py-3"
									>{@render filterExample(rule.code)}</Table.Cell
								>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>

			<div class="space-y-3">
				<div>
					<h3 class="text-sm font-bold text-slate-900">ตัวอย่างบนตาราง</h3>
					<p class="text-sm text-slate-600">
						เลือกเฉพาะช่องที่หน้านั้นต้องใช้ กดปุ่มค้นหาแล้วรายการจึงเปลี่ยน
					</p>
				</div>
				<Tabs.Root bind:value={ticketView} class="gap-4">
					<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
						<h4 class="text-base font-bold text-slate-900">ตั๋วเบิก</h4>
						<Tabs.List
							class="h-11 w-full gap-1 border border-slate-200 bg-white p-1 shadow-2xs sm:w-auto"
							aria-label="มุมมองรายการตั๋ว"
						>
							<Tabs.Trigger value="ticket" class={VIEW_TAB}>ตามตั๋ว</Tabs.Trigger>
							<Tabs.Trigger value="place" class={VIEW_TAB}>แยกตามจุดหมาย</Tabs.Trigger>
						</Tabs.List>
					</div>
					<form
						onsubmit={searchTickets}
						role="search"
						aria-label="ค้นหาและกรองตั๋ว"
						class="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs"
					>
						<div class="flex flex-col gap-4 xl:flex-row xl:items-end">
							<div
								class="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-[1fr_12rem_16rem]"
							>
								<div class="min-w-0 space-y-1.5 sm:col-span-2 xl:col-span-1">
									<Label for="tf-text" class="text-sm font-semibold text-slate-700">คำค้นหา</Label>
									<div class="relative">
										<Search
											class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-500"
											aria-hidden="true"
										/>
										<Input
											type="search"
											id="tf-text"
											bind:value={ticketFilter.text}
											placeholder="ค้นหาเลขที่ตั๋วหรือผู้ร้องขอ"
											autocomplete="off"
											class="h-11 pl-9 text-sm {FOCUS_RING}"
										/>
									</div>
								</div>
								<div class="min-w-0 space-y-1.5">
									<Label for="tf-status" class="text-sm font-semibold text-slate-700">สถานะ</Label>
									<Select.Root type="single" bind:value={ticketFilter.status}>
										<Select.Trigger
											id="tf-status"
											class="w-full data-[size=default]:h-11 {FOCUS_RING}"
										>
											{ticketStatuses.find((o) => o.value === ticketFilter.status)?.label ??
												'ทุกสถานะ'}
										</Select.Trigger>
										<Select.Content>
											<Select.Item value="" label="ทุกสถานะ" />
											{#each ticketStatuses as option (option.value)}
												<Select.Item value={option.value} label={option.label} />
											{/each}
										</Select.Content>
									</Select.Root>
								</div>
								<div class="min-w-0 space-y-1.5">
									<Label for="tf-range" class="text-sm font-semibold text-slate-700"
										>วันที่สร้าง</Label
									>
									<DateRangePicker
										id="tf-range"
										ariaLabel="วันที่สร้าง"
										from={ticketFilter.from}
										to={ticketFilter.to}
										onRangeChange={(next) => (ticketFilter = { ...ticketFilter, ...next })}
										class="h-11 min-w-0 bg-white text-sm [&_svg]:mr-1.5 {FOCUS_RING}"
									/>
								</div>
							</div>
							<div class="flex flex-col gap-2 sm:flex-row-reverse">
								<Button type="submit" class="h-11 w-full sm:w-auto {FOCUS_RING}">ค้นหา</Button>
								<Button
									type="button"
									variant="outline"
									class="h-11 w-full sm:w-auto {FOCUS_RING}"
									onclick={clearTickets}>ล้างตัวกรอง</Button
								>
							</div>
						</div>
					</form>

					{#if ticketFound.length === 0}
						<p
							class="rounded-xl border border-dashed border-border bg-white py-16 text-center text-sm text-slate-500"
							role="status"
						>
							ไม่พบรายการ
						</p>
					{:else}
						<Tabs.Content value="ticket" class="space-y-4">
							<Table.Root
								containerClass="rounded-xl border border-slate-200/80 bg-white shadow-2xs"
							>
								<Table.Header class="bg-slate-50">
									<Table.Row class="hover:bg-transparent">
										<Table.Head class="px-4 text-xs font-semibold text-slate-600"
											>เลขที่ตั๋ว</Table.Head
										>
										<Table.Head class="px-4 text-xs font-semibold text-slate-600"
											>ผู้ร้องขอ</Table.Head
										>
										<Table.Head class="px-4 text-xs font-semibold text-slate-600">ประเภท</Table.Head
										>
										<Table.Head class="px-4 text-xs font-semibold text-slate-600"
											>จุดหมาย</Table.Head
										>
										<Table.Head class="px-4 text-xs font-semibold text-slate-600">จำนวน</Table.Head>
										<Table.Head class="px-4 text-xs font-semibold text-slate-600">สถานะ</Table.Head>
										<Table.Head class="px-4 text-xs font-semibold text-slate-600"
											>วันที่สร้าง</Table.Head
										>
										<Table.Head class="px-4 text-xs font-semibold text-slate-600">จัดการ</Table.Head
										>
									</Table.Row>
								</Table.Header>
								<Table.Body>
									{#each ticketShown as row (row.no)}
										<Table.Row>
											<Table.Cell class="px-4 font-semibold text-slate-900">{row.no}</Table.Cell>
											<Table.Cell class="px-4">{row.by}</Table.Cell>
											<Table.Cell class="px-4"
												>{ticketTypes.find((o) => o.value === row.type)?.label}</Table.Cell
											>
											<Table.Cell class="px-4">{row.place}</Table.Cell>
											<Table.Cell class="px-4 tabular-nums"
												>{row.qty.toLocaleString('th-TH')}</Table.Cell
											>
											<Table.Cell class="px-4"><TicketStatusBadge status={row.status} /></Table.Cell
											>
											<Table.Cell class="px-4 tabular-nums"
												>{formatThaiShortDate(row.at)}</Table.Cell
											>
											<Table.Cell class="px-4">
												<Button
													variant="outline"
													class="h-9 gap-1.5 rounded-lg border-slate-200 px-3 font-semibold text-slate-700 {FOCUS_RING}"
												>
													<Eye class="size-3.5" />
													<span>ดูรายละเอียด</span>
												</Button>
											</Table.Cell>
										</Table.Row>
									{/each}
								</Table.Body>
							</Table.Root>
							<div class="space-y-2">
								<PaginationControls
									bind:page={ticketPage}
									count={ticketFound.length}
									perPage={TICKET_PAGE_SIZE}
									class="min-h-11 min-w-10 px-0 sm:min-w-11 sm:px-2.5 {FOCUS_RING}"
								/>
								<p class="text-center text-sm text-slate-500 tabular-nums">
									ทั้งหมด {ticketFound.length.toLocaleString('th-TH')} รายการ
								</p>
							</div>
						</Tabs.Content>
						<Tabs.Content value="place" class="space-y-4">
							<Table.Root
								containerClass="rounded-xl border border-slate-200/80 bg-white shadow-2xs"
							>
								<Table.Header class="bg-slate-50">
									<Table.Row class="hover:bg-transparent">
										<Table.Head class="px-4 text-xs font-semibold text-slate-600"
											>จุดหมาย</Table.Head
										>
										<Table.Head class="px-4 text-xs font-semibold text-slate-600"
											>จำนวนตั๋ว</Table.Head
										>
										<Table.Head class="px-4 text-xs font-semibold text-slate-600"
											>ยังไม่เสร็จ</Table.Head
										>
										<Table.Head class="px-4 text-xs font-semibold text-slate-600"
											>เลขที่ตั๋ว</Table.Head
										>
									</Table.Row>
								</Table.Header>
								<Table.Body>
									{#each ticketsByPlace as group (group.place)}
										<Table.Row>
											<Table.Cell class="px-4 font-semibold text-slate-900"
												>{group.place}</Table.Cell
											>
											<Table.Cell class="px-4 tabular-nums">{group.rows.length}</Table.Cell>
											<Table.Cell class="px-4 tabular-nums"
												>{group.rows.filter((r) => !['COMPLETED', 'CANCELLED'].includes(r.status))
													.length}</Table.Cell
											>
											<Table.Cell class="px-4">{group.rows.map((r) => r.no).join(', ')}</Table.Cell>
										</Table.Row>
									{/each}
								</Table.Body>
							</Table.Root>
							<p class="text-center text-sm text-slate-500 tabular-nums">
								ทั้งหมด {ticketsByPlace.length.toLocaleString('th-TH')} จุดหมาย
							</p>
						</Tabs.Content>
					{/if}
				</Tabs.Root>
			</div>
		</section>

		<!-- 13. หน้าต่างซ้อนและข้อความแจ้งผล -->
		<section
			class="space-y-6 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs sm:p-10"
		>
			<div
				class="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center"
			>
				<div>
					<div class="flex items-center gap-2">
						<ShieldAlert class="h-5 w-5 text-[#0A2647]" />
						<h2 class="text-xl font-bold text-slate-900">13. หน้าต่างซ้อนและข้อความแจ้งผล</h2>
					</div>
					<p class="mt-0.5 text-xs text-slate-500">
						หน้าต่างซ้อนมีแค่หัวข้อกับคำอธิบาย ปุ่มยกเลิกอยู่ซ้าย ปุ่มหลักอยู่ขวา
					</p>
				</div>
				<div class="flex items-center gap-2">
					<Button variant="outline" class="h-11 {FOCUS_RING}" onclick={() => toggleCode('dialogs')}>
						<Code />
						<span>{showCode.dialogs ? 'Hide Code' : 'View Code'}</span>
					</Button>
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => copySnippet(SNIPPETS.dialogs, 'Dialog Snippet')}
					>
						<Copy />
						<span>Copy</span>
					</Button>
				</div>
			</div>

			{#if showCode.dialogs}
				<div
					class="overflow-x-auto rounded-xl border border-slate-800 bg-[#0B1120] p-4 font-mono text-xs text-slate-300"
				>
					<pre>{SNIPPETS.dialogs}</pre>
				</div>
			{/if}

			<div class="flex flex-wrap items-center gap-3">
				<Dialog.Root bind:open={isDialogOpen}>
					<Dialog.Trigger>
						{#snippet child({ props })}
							<Button variant="outline" class="h-11 {FOCUS_RING}" {...props}>เปิดหน้าต่าง</Button>
						{/snippet}
					</Dialog.Trigger>
					<Dialog.Content>
						<Dialog.Header>
							<Dialog.Title>บันทึกการแก้ไข?</Dialog.Title>
							<Dialog.Description>ข้อมูลใหม่จะแทนที่ข้อมูลเดิมของศูนย์นี้</Dialog.Description>
						</Dialog.Header>
						<Dialog.Footer>
							<Button
								variant="outline"
								class="h-11 {FOCUS_RING}"
								onclick={() => (isDialogOpen = false)}>ยกเลิก</Button
							>
							<Button
								class="h-11 {FOCUS_RING}"
								onclick={() => {
									isDialogOpen = false;
									toast.success('บันทึกแล้ว');
								}}>บันทึก</Button
							>
						</Dialog.Footer>
					</Dialog.Content>
				</Dialog.Root>
				<Button
					variant="outline"
					class="h-11 {FOCUS_RING}"
					onclick={() => toast.success('บันทึกแล้ว')}>แจ้งว่าสำเร็จ</Button
				>
				<Button
					variant="outline"
					class="h-11 {FOCUS_RING}"
					onclick={() => toast.error('บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง')}>แจ้งว่าไม่สำเร็จ</Button
				>
			</div>
		</section>

		<!-- 14. หัวหน้าเพจ แท็บ และปุ่ม -->
		<section
			class="space-y-6 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs sm:p-10"
		>
			<div
				class="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center"
			>
				<div>
					<div class="flex items-center gap-2">
						<Compass class="h-5 w-5 text-[#0A2647]" />
						<h2 class="text-xl font-bold text-slate-900">14. หัวหน้าเพจ แท็บ และปุ่ม</h2>
					</div>
					<p class="mt-0.5 text-xs text-slate-500">
						หัวหน้าเพจมี 2 แบบ: ส่วนลงทะเบียน และหน้าหลังบ้านอื่น ปุ่มหลักอยู่ขวาทั้งคู่
					</p>
				</div>
				<div class="flex items-center gap-2">
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => toggleCode('navigation')}
					>
						<Code />
						<span>{showCode.navigation ? 'Hide Code' : 'View Code'}</span>
					</Button>
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => copySnippet(SNIPPETS.navigation, 'Navigation Snippet')}
					>
						<Copy />
						<span>Copy</span>
					</Button>
				</div>
			</div>

			{#if showCode.navigation}
				<div
					class="overflow-x-auto rounded-xl border border-slate-800 bg-[#0B1120] p-4 font-mono text-xs text-slate-300"
				>
					<pre>{SNIPPETS.navigation}</pre>
				</div>
			{/if}

			<div class="space-y-6">
				<div class="space-y-2">
					<h3 class="text-sm font-bold text-slate-900">แบบที่ 1 ส่วนลงทะเบียน</h3>
					<div class="rounded-xl bg-domain-registration-subtle p-6">
						<header class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
							<div class="flex items-center gap-3">
								<Button
									href="/design-system"
									variant="outline"
									size="icon"
									class="size-11 shrink-0 rounded-full bg-white shadow-2xs {FOCUS_RING}"
									aria-label="ย้อนกลับ"
								>
									<ArrowLeft />
								</Button>
								<div>
									<div class="flex items-center gap-2">
										<ClipboardList
											class="size-6 shrink-0 text-domain-registration"
											aria-hidden="true"
										/>
										<h4 class="text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">
											ทะเบียนผู้พักพิง
										</h4>
									</div>
									<p class="mt-0.5 text-sm text-slate-500">รับรายงานตัวและลงทะเบียนหน้างาน</p>
								</div>
							</div>
							<Button class="h-11 {FOCUS_RING}"><UserPlus /> ลงทะเบียน</Button>
						</header>
					</div>
				</div>
				<div class="space-y-2">
					<h3 class="text-sm font-bold text-slate-900">แบบที่ 2 หน้าหลังบ้านอื่น</h3>
					<div class="rounded-xl border border-slate-200/80 bg-[#F8FAFC]">
						<StaffPageShell
							title="จัดการผู้ใช้งานและสิทธิ์"
							description="เพิ่ม แก้ไข และกำหนดสิทธิ์ผู้ใช้งาน"
						>
							{#snippet actions()}
								<Button class="h-11 {FOCUS_RING}"><Plus /> เพิ่มผู้ใช้ใหม่</Button>
							{/snippet}
							<Tabs.Root value="overview">
								<Tabs.List
									class="h-auto w-full justify-start gap-1 overflow-x-auto rounded-none border-b border-border bg-transparent p-0"
								>
									<Tabs.Trigger
										value="overview"
										class="h-auto flex-none gap-1.5 rounded-none border-0 border-b-2 border-transparent bg-transparent px-3 pb-2.5 text-sm font-medium text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:font-bold data-[state=active]:text-foreground data-[state=active]:shadow-none {FOCUS_RING} focus-visible:ring-inset"
										>ภาพรวม</Tabs.Trigger
									>
									<Tabs.Trigger
										value="people"
										class="h-auto flex-none gap-1.5 rounded-none border-0 border-b-2 border-transparent bg-transparent px-3 pb-2.5 text-sm font-medium text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:font-bold data-[state=active]:text-foreground data-[state=active]:shadow-none {FOCUS_RING} focus-visible:ring-inset"
										>ผู้พักพิง</Tabs.Trigger
									>
									<Tabs.Trigger
										value="stock"
										class="h-auto flex-none gap-1.5 rounded-none border-0 border-b-2 border-transparent bg-transparent px-3 pb-2.5 text-sm font-medium text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:font-bold data-[state=active]:text-foreground data-[state=active]:shadow-none {FOCUS_RING} focus-visible:ring-inset"
										>คลังสิ่งของ</Tabs.Trigger
									>
								</Tabs.List>
							</Tabs.Root>
						</StaffPageShell>
					</div>
				</div>
				<div class="flex flex-wrap items-center gap-2.5">
					<Button class="h-11 {FOCUS_RING}">ปุ่มหลัก</Button>
					<Button variant="outline" class="h-11 {FOCUS_RING}">ปุ่มรอง</Button>
					<Button variant="destructive" class="h-11 {FOCUS_RING}">ลบ</Button>
				</div>
			</div>
		</section>

		<!-- 15. แท็บหมวดข้อมูล -->
		<section
			class="space-y-6 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs sm:p-10"
		>
			<div
				class="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center"
			>
				<div>
					<div class="flex items-center gap-2">
						<Folder class="h-5 w-5 text-[#0A2647]" />
						<h2 class="text-xl font-bold text-slate-900">15. แท็บหมวดข้อมูล</h2>
					</div>
					<p class="mt-0.5 text-xs text-slate-500">
						ใช้กับหน้าข้อมูลของคนหรือศูนย์ที่มีหลายหมวด หน้าอื่นใช้แท็บเส้นใต้ในหัวข้อ 14
					</p>
				</div>
				<div class="flex items-center gap-2">
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => toggleCode('folderTabs')}
					>
						<Code />
						<span>{showCode.folderTabs ? 'Hide Code' : 'View Code'}</span>
					</Button>
					<Button
						variant="outline"
						class="h-11 {FOCUS_RING}"
						onclick={() => copySnippet(SNIPPETS.folderTabs, 'Folder Tabs Snippet')}
					>
						<Copy />
						<span>Copy</span>
					</Button>
				</div>
			</div>

			{#if showCode.folderTabs}
				<div
					class="overflow-x-auto rounded-xl border border-slate-800 bg-[#0B1120] p-4 font-mono text-xs text-slate-300"
				>
					<pre>{SNIPPETS.folderTabs}</pre>
				</div>
			{/if}

			<ul class="list-disc space-y-1 pl-5 text-sm text-slate-600">
				<li>แต่ละหมวดมีไอคอนและสีของตัวเอง แผงเนื้อหาใช้สีเดียวกับแท็บที่เลือก</li>
				<li>จุดสีส้มคือยังไม่บันทึก ไอคอนสีแดงคือมีข้อมูลที่ต้องแก้ไข</li>
				<li>จอแคบใช้ชื่อย่อ และเลื่อนแท็บด้วยปุ่มลูกศรซ้ายขวาได้</li>
			</ul>

			{#each folderTabDemos as demo (demo.key)}
				{@const current = demo.tabs.find((tab) => tab.id === demo.active) ?? demo.tabs[0]!}
				<div class="space-y-2">
					<h3 class="text-sm font-bold text-slate-900">{demo.title}</h3>
					<div>
						<FolderTabs
							tabs={demo.tabs.map((tab) => ({
								...tab,
								panelId: tab.id === current.id ? `${demo.key}-panel` : undefined
							}))}
							active={demo.active}
							ariaLabel={demo.aria}
							onSelect={demo.select}
						/>
						<div
							role="tabpanel"
							id="{demo.key}-panel"
							aria-labelledby={current.domId}
							class="rounded-2xl p-3 min-[641px]:rounded-t-none min-[641px]:p-5 {TAB_TONE_CLASS[
								current.tone
							].panel}"
						>
							<div class="rounded-2xl border border-slate-200 bg-white px-4 py-4 min-[641px]:px-5">
								<h4 class="text-xl font-bold text-slate-900">{current.label}</h4>
								<p class="mt-0.5 text-sm text-slate-500">{current.desc}</p>
							</div>
						</div>
					</div>
				</div>
			{/each}
		</section>
	</div>
</div>
