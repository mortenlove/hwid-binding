import wmi
import platform
import socket
import json
import requests
import os
from dotenv import load_dotenv

# Загружаем переменные окружения из .env
load_dotenv()

REGISTERED_FILE = "registered_data.json"
SERVER_URL = f"http://{os.getenv('HOST')}:{os.getenv('PORT')}"

def load_registered_data():
    if not os.path.exists(REGISTERED_FILE):
        return None
    with open(REGISTERED_FILE, "r", encoding="utf-8") as f:
        data = json.load(f)
    return data.get("key")

def save_registered_data(key):
    with open(REGISTERED_FILE, "w", encoding="utf-8") as f:
        json.dump({"key": key}, f, ensure_ascii=False, indent=2)

def get_wmi_client():
    return wmi.WMI()

def get_hostname():
    return socket.gethostname()

def get_os_info():
    return platform.platform()

def get_cpu_info(c):
    cpus = c.Win32_Processor()
    if not cpus:
        return {"name": "Unknown", "cores": 0, "logicalProcessors": 0}
    cpu = cpus[0]
    return {
        "name": cpu.Name.strip(),
        "cores": cpu.NumberOfCores,
        "logicalProcessors": cpu.NumberOfLogicalProcessors,
    }

def get_bios_info(c):
    bios_list = c.Win32_BIOS()
    if not bios_list:
        return {"manufacturer": "Unknown", "serialNumber": "Unknown"}
    bios = bios_list[0]
    return {
        "manufacturer": bios.Manufacturer.strip() if bios.Manufacturer else "Unknown",
        "serialNumber": bios.SerialNumber.strip() if bios.SerialNumber else "Unknown",
    }

def get_video_cards_info(c):
    video_cards = []
    for vc in c.Win32_VideoController():
        video_cards.append(
            {
                "name": vc.Name.strip() if vc.Name else "Unknown",
                "manufacturer": vc.AdapterCompatibility.strip() if vc.AdapterCompatibility else "Unknown",
                "videoProcessor": vc.VideoProcessor.strip() if vc.VideoProcessor else "Unknown",
                "pnpDeviceID": vc.PNPDeviceID.strip() if vc.PNPDeviceID else "Unknown",
            }
        )
    return video_cards

def get_hdd_info(c):
    hdds = []
    for disk in c.Win32_DiskDrive():
        serial = getattr(disk, "SerialNumber", None)
        hdds.append(
            {
                "model": disk.Model.strip() if disk.Model else "Unknown",
                "serialNumber": serial.strip() if serial else "Unknown",
            }
        )
    return hdds

def compare_pc_data(server_data, local_data, path=""):
    differences = []

    def normalize(val):
        return val.strip().lower() if isinstance(val, str) else val

    if isinstance(server_data, dict) and isinstance(local_data, dict):
        keys = set(server_data.keys()).union(local_data.keys())
        for key in keys:
            new_path = f"{path}.{key}" if path else key
            if key not in server_data:
                differences.append(f"{new_path}: отсутствует на сервере")
            elif key not in local_data:
                differences.append(f"{new_path}: отсутствует локально")
            else:
                differences.extend(compare_pc_data(server_data[key], local_data[key], new_path))
    elif isinstance(server_data, list) and isinstance(local_data, list):
        if len(server_data) != len(local_data):
            differences.append(f"{path}: количество элементов различается (сервер={len(server_data)}, локально={len(local_data)})")
        else:
            for i, (s_item, l_item) in enumerate(zip(server_data, local_data)):
                differences.extend(compare_pc_data(s_item, l_item, f"{path}[{i}]"))
    else:
        if normalize(server_data) != normalize(local_data):
            differences.append(f"{path}: сервер='{server_data}' | локально='{local_data}'")
    return differences

def check_ban_in_response(resp_json):
    if not resp_json.get("ok", True) and resp_json.get("error") == "Key is banned":
        print("❌ Ваш ключ заблокирован и не может быть использован.")
        return True
    return False

def main():
    c = get_wmi_client()
    reg_key = load_registered_data()

    pc_info = {
        "pcName": get_hostname(),
        "os": get_os_info(),
        "cpu": get_cpu_info(c),
        "bios": get_bios_info(c),
        "videoCards": get_video_cards_info(c),
        "hdds": get_hdd_info(c),
    }

    if reg_key:
        key = reg_key
        # print(f"[DEBUG] Ключ загружен из файла: {key}")  # Тестовый вывод для разработчиков
    else:
        key = input("Введите ключ: ").strip()

    # print("[DEBUG] Отправляемые данные ПК:")  # Тестовый вывод для разработчиков
    # print(json.dumps(pc_info, ensure_ascii=False, indent=2, sort_keys=True))  # Тестовый вывод для разработчиков

    try:
        resp = requests.post(
            f"{SERVER_URL}/validate-key",
            json={"key": key, "pcData": pc_info},
            headers={"Content-Type": "application/json; charset=utf-8"},
            timeout=10,
        )

        if resp.status_code == 403:
            try:
                resp_json = resp.json()
            except ValueError:
                print("❌ Сервер вернул 403, но не прислал JSON.")
                return

            if check_ban_in_response(resp_json):
                if os.path.exists(REGISTERED_FILE):
                    os.remove(REGISTERED_FILE)
                    print("🗑 Сохранённый ключ удалён.")
                return
            else:
                print("❌ Доступ запрещён: ", resp_json)
                return

        resp.raise_for_status()
        resp_json = resp.json()

    except requests.RequestException as e:
        print(f"Ошибка при проверке ключа на сервере: {e}")
        return

    if not resp_json.get("registered", False):
        ans = input("Сервер: ключ не зарегистрирован. Зарегистрировать? (y/n): ").strip().lower()
        if ans != "y":
            print("Регистрация отменена.")
            return

        try:
            reg_resp = requests.post(
                f"{SERVER_URL}/register-key",
                json={"key": key, "pcData": pc_info},
                headers={"Content-Type": "application/json; charset=utf-8"},
                timeout=10,
            )
            reg_resp.raise_for_status()
        except requests.RequestException as e:
            print(f"Ошибка регистрации ключа на сервере: {e}")
            return

        reg_json = reg_resp.json()
        if check_ban_in_response(reg_json):
            return

        save_registered_data(key)
        print("Ключ успешно зарегистрирован и сохранён.")
        return

    server_pc_data = resp_json.get("data", {}).get("pcData")
    differences = compare_pc_data(server_pc_data, pc_info)
    if differences:
        # print("[DEBUG] Обнаружены различия в данных:")  # Тестовый вывод для разработчиков
        # for diff in differences:  # Тестовый вывод для разработчиков
        #     print(f" - {diff}")  # Тестовый вывод для разработчиков
        print("Данные не совпадают — сохранение отменено.")
    else:
        print("Данные совпадают.")
        save_registered_data(key)
        print("Ключ успешно проверен и сохранён.")

if __name__ == "__main__":
    main()
